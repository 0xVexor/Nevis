import ObjectiveC
import SwiftUI
import WebKit

private final class CleanWebView: WKWebView, UIScrollViewDelegate {
    override init(frame: CGRect, configuration: WKWebViewConfiguration) {
        super.init(frame: frame, configuration: configuration)
        scrollView.delegate = self
        scrollView.contentInsetAdjustmentBehavior = .never
        scrollView.minimumZoomScale = 1.0
        scrollView.maximumZoomScale = 1.0
        scrollView.bouncesZoom = false
        scrollView.pinchGestureRecognizer?.isEnabled = false
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        if scrollView.contentOffset != .zero {
            scrollView.contentOffset = .zero
        }
    }

    func viewForZooming(in scrollView: UIScrollView) -> UIView? { nil }

    override func layoutSubviews() {
        super.layoutSubviews()
        hideFormAccessory()
        if scrollView.contentOffset != .zero {
            scrollView.contentOffset = .zero
        }
    }

    private func hideFormAccessory() {
        guard let target = scrollView.subviews.first(where: { String(describing: type(of: $0)).hasPrefix("WKContent") }),
              let cls = object_getClass(target) else { return }
        let name = "NevisNoAccessoryContentView"
        if NSStringFromClass(cls) == name { return }
        let subclass: AnyClass
        if let existing = objc_getClass(name) as? AnyClass {
            subclass = existing
        } else {
            guard let created = objc_allocateClassPair(cls, name, 0) else { return }
            let imp = imp_implementationWithBlock({ (_: AnyObject) -> AnyObject? in nil } as @convention(block) (AnyObject) -> AnyObject?)
            class_addMethod(created, #selector(getter: UIResponder.inputAccessoryView), imp, "@@:")
            objc_registerClassPair(created)
            subclass = created
        }
        object_setClass(target, subclass)
    }
}

// One WebKit context owns the workspace runtime and its live ProseMirror view.
@MainActor
final class Workspace: NSObject, WKNavigationDelegate {
    let web: WKWebView
    let events = EditorEvents()
    init(space: ServerWorkspace? = nil) {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.userContentController.add(events, name: "editorAccess")
        configuration.userContentController.add(events, name: "pickImage")
        configuration.userContentController.add(events, name: "pickCoverImage")
        configuration.userContentController.add(events, name: "dismissKeyboard")
        configuration.userContentController.add(events, name: "recordVoice")
        configuration.userContentController.add(events, name: "openUrl")
        configuration.userContentController.add(events, name: "sheetColor")
        configuration.userContentController.add(events, name: "syncApplied")
        configuration.userContentController.add(HapticBridge(), name: "haptic")
        if let space {
            configuration.userContentController.addScriptMessageHandler(OperationsTransport(space: space, events: events), contentWorld: .page, name: "transport")
        }
        web = CleanWebView(frame: .zero, configuration: configuration)
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        super.init()
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let local = Bundle.main.url(forResource: "workspace", withExtension: "html")
        if action.request.url == local && action.targetFrame?.isMainFrame == true {
            decisionHandler(.allow)
            return
        }
        if action.navigationType == .linkActivated,
           let url = action.request.url,
           let scheme = url.scheme?.lowercased(),
           ["http", "https", "mailto", "tel"].contains(scheme) {
            UIApplication.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    private var navigation: CheckedContinuation<Void, Error>?
    private var needsReload = false
    private var recovery: Task<Void, Error>?
    private var scope: [String: Any]?

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        needsReload = true
        events.terminated?()
        finish(.failure(CocoaError(.executableLoad)))
    }

    private func recoverIfNeeded() async throws {
        if let recovery { return try await recovery.value }
        guard needsReload else { return }
        let task = Task { @MainActor in
            try await start()
            if let scope { _ = try await invoke("connect", scope, as: Bool.self) }
            needsReload = false
        }
        recovery = task
        defer { recovery = nil }
        try await task.value
    }

    func start() async throws {
        let url = Bundle.main.url(forResource: "workspace", withExtension: "html")!
        web.navigationDelegate = self
        try await withCheckedThrowingContinuation { continuation in
            navigation = continuation
            web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { finish(.success(())) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { finish(.failure(error)) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { finish(.failure(error)) }
    private func finish(_ result: Result<Void, Error>) {
        navigation?.resume(with: result)
        navigation = nil
    }

    func call<T: Decodable>(_ command: String, _ input: Any, as: T.Type) async throws -> T {
        try await recoverIfNeeded()
        let value = try await invoke(command, input, as: T.self)
        if command == "connect" { scope = input as? [String: Any] }
        return value
    }

    private func invoke<T: Decodable>(_ command: String, _ input: Any, as: T.Type) async throws -> T {
        let value = try await web.callAsyncJavaScript("await window.nevisReady; return JSON.stringify(await Nevis.execute(command, input))",
            arguments: ["command": command, "input": input], in: nil, contentWorld: .page)
        guard let json = value as? String else { throw CocoaError(.coderReadCorrupt) }
        return try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }
}

struct TaskItem: Codable, Identifiable {
    let id, pageId, pageTitle, pageIcon, blockId, text: String
    let pageTitleDir: String?
    let dir: String?
    let ordinal: Int
    var checked: Bool
    let isInbox: Bool
    let isList: Bool
    let modified: Double
    var sourceLabel: String { isInbox ? phrase("Inbox", "صندوق کارها") : (pageTitle.isEmpty ? phrase("Untitled", "بدون عنوان") : pageTitle) }
}

struct TasksPayload: Decodable {
    let inboxId: String
    let items: [TaskItem]
}

struct FlashcardItem: Codable, Identifiable {
    let id, pageId, pageTitle, pageIcon, question, answer: String
    let pageTitleDir: String?
    let questionDir: String?
    let answerDir: String?
    let answerDirs: [String?]?
    let due, learned: Bool
    let dueAt: Double
    let intervals: [String]
    /// the card's own tags, and the tags it gets from its deck page and the pages above
    let tags: [String]?
    let deckTags: [String]?
    var deckTitle: String { pageTitle.isEmpty ? phrase("Untitled", "بدون عنوان") : pageTitle }
}

/// One row of the deck list: a deck (a page with cards) or a group (a page above decks), already in tree order (Engine deckRows).
struct DeckRow: Codable, Identifiable {
    let kind, id, title, icon: String
    let titleDir: String?
    let depth, total, due, learned: Int
    let open: Bool
    var isGroup: Bool { kind == "group" }
    var rowId: String { kind + ":" + id }
    var name: String { title.isEmpty ? phrase("Untitled", "بدون عنوان") : title }
    var mastery: Double { total > 0 ? Double(learned) / Double(total) : 0 }
}

struct DeckTag: Codable, Identifiable {
    let id, name: String
}

struct DeckRowsPayload: Codable {
    let rows: [DeckRow]
    let tags: [DeckTag]
    let tagId: String
    let dueCount: Int
}

struct FlashcardsPayload: Decodable {
    let cards: [FlashcardItem]
    let times: [Double]
}

struct GraphNode: Codable, Identifiable {
    let id, title, icon: String
    let titleDir: String?
    let isFolder: Bool
    var name: String { title.isEmpty ? phrase("Untitled", "بدون عنوان") : title }
}

struct TrashedItem: Codable, Identifiable {
    let id, title, icon: String
    let titleDir: String?
    let trashedAt: Double
    var name: String { title.isEmpty ? phrase("Untitled", "بدون عنوان") : title }
}

struct GraphData: Decodable {
    let nodes: [GraphNode]
    let edges: [[String]]
}

@MainActor
final class EditorEvents: NSObject, WKScriptMessageHandler {
    var accessChanged: ((Bool, Bool) -> Void)?
    var pickImageRequested: (() -> Void)?
    var pickCoverImageRequested: (() -> Void)?
    var dismissKeyboardRequested: (() -> Void)?
    var recordVoiceRequested: (() -> Void)?
    var sheetColorChanged: ((Color?) -> Void)?
    var syncApplied: (() -> Void)?
    var onWorkspaceMissing: (() -> Void)?
    var terminated: (() -> Void)?

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame else { return }
        if message.name == "syncApplied" {
            syncApplied?()
            return
        }
        if message.name == "pickImage" {
            pickImageRequested?()
            return
        }
        if message.name == "pickCoverImage" {
            pickCoverImageRequested?()
            return
        }
        if message.name == "dismissKeyboard" {
            dismissKeyboardRequested?()
            return
        }
        if message.name == "recordVoice" {
            recordVoiceRequested?()
            return
        }
        if message.name == "openUrl" {
            if let raw = (message.body as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
               let url = URL(string: raw),
               let scheme = url.scheme?.lowercased(),
               ["http", "https", "mailto", "tel"].contains(scheme) {
                UIApplication.shared.open(url)
            }
            return
        }
        if message.name == "sheetColor" {
            let raw = (message.body as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            sheetColorChanged?(Self.parseCssRgb(raw))
            return
        }
        guard let values = message.body as? [String: Bool],
              let editable = values["editable"], let editing = values["editing"] else { return }
        accessChanged?(editable, editing)
    }

    private static func parseCssRgb(_ raw: String) -> Color? {
        guard raw.hasPrefix("rgb") else { return nil }
        let nums = raw
            .replacingOccurrences(of: "rgba(", with: "")
            .replacingOccurrences(of: "rgb(", with: "")
            .replacingOccurrences(of: ")", with: "")
            .split(separator: ",")
            .compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
        guard nums.count >= 3 else { return nil }
        return Color(red: nums[0] / 255.0, green: nums[1] / 255.0, blue: nums[2] / 255.0)
    }
}

@MainActor
private final class HapticBridge: NSObject, WKScriptMessageHandler {
    private let light = UIImpactFeedbackGenerator(style: .light)
    private let selection = UISelectionFeedbackGenerator()
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let kind = message.body as? String else { return }
        if kind == "selection" { selection.selectionChanged() }
        else { light.impactOccurred() }
    }
}

private final class OperationsTransport: NSObject, WKScriptMessageHandlerWithReply {
    let space: ServerWorkspace
    weak var events: EditorEvents?
    init(space: ServerWorkspace, events: EditorEvents) {
        self.space = space
        self.events = events
    }
    private var requests: [String: Task<Void, Never>] = [:]

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let args = message.body as? [String: Any] else {
            replyHandler(nil, "Invalid operation"); return
        }
        if let id = args["cancel"] as? String {
            requests[id]?.cancel()
            replyHandler(true, nil)
            return
        }
        guard let id = args["request"] as? String, requests[id] == nil, let path = args["path"] as? String,
              let method = args["method"] as? String, let body = args["body"] as? String,
              ["GET", "HEAD"].contains(method) || ["owner", "editor"].contains(space.role) else {
            replyHandler(nil, "Invalid request"); return
        }
        requests[id] = Task { @MainActor in
            defer { requests.removeValue(forKey: id) }
            do {
                let res = try await ServerClient.shared.operations(workspace: space.id, path: path, method: method, body: body,
                    binary: args["binary"] as? Bool == true, headers: args["headers"] as? [String: String] ?? [:])
                if (res["status"] as? Int) == 404, path.contains("/ops") {
                    events?.onWorkspaceMissing?()
                }
                replyHandler(res, nil)
            }
            catch { replyHandler(nil, error.localizedDescription) }
        }
    }
}
