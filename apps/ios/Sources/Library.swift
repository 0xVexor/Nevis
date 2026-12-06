import LocalAuthentication
import ObjectiveC
import SwiftUI
import WebKit
import WidgetKit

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
    let ordinal: Int
    var checked: Bool
    let isInbox: Bool
    let isList: Bool
    let modified: Double
    var sourceLabel: String { isInbox ? phrase("Inbox", "صندوق کارها") : (pageTitle.isEmpty ? phrase("Untitled", "بدون عنوان") : pageTitle) }
}

private struct TasksPayload: Decodable {
    let inboxId: String
    let items: [TaskItem]
}

struct FlashcardItem: Codable, Identifiable {
    let id, pageId, pageTitle, pageIcon, question, answer: String
    let due, learned: Bool
    let dueAt: Double
    let intervals: [String]
    var deckTitle: String { pageTitle.isEmpty ? phrase("Untitled", "بدون عنوان") : pageTitle }
}

private struct FlashcardsPayload: Decodable {
    let cards: [FlashcardItem]
    let times: [Double]
}

@MainActor
final class Library: ObservableObject {
    private(set) var workspace = Workspace()
    @Published private(set) var space: ServerWorkspace?
    var writable: Bool { space.map { ["owner", "editor"].contains($0.role) } ?? true }
    private static let savedWorkspaceKey = "nevis.activeWorkspace"

    private static func loadSavedWorkspace() -> ServerWorkspace? {
        guard let data = UserDefaults.standard.data(forKey: savedWorkspaceKey) else { return nil }
        return try? JSONDecoder().decode(ServerWorkspace.self, from: data)
    }

    private static func saveWorkspace(_ space: ServerWorkspace?) {
        if let space, let data = try? JSONEncoder().encode(space) {
            UserDefaults.standard.set(data, forKey: savedWorkspaceKey)
        } else {
            UserDefaults.standard.removeObject(forKey: savedWorkspaceKey)
        }
    }

    private func resolvedIdentity() async throws -> ServerClient.Identity {
        do { return try await ServerClient.shared.identity() }
        catch ServerError.unauthorized { throw ServerError.unauthorized }
        catch {
            if let cached = ServerClient.shared.cachedIdentity() { return cached }
            throw error
        }
    }

    func select(_ selected: ServerWorkspace?) async throws {
        let candidate = Workspace(space: selected)
        try await candidate.start()
        if let selected {
            let identity = try await resolvedIdentity()
            let args: [String: Any] = ["ws": selected.id, "device": identity.device.id, "account": identity.account.id,
                "writable": ["owner", "editor"].contains(selected.role)]
            _ = try await candidate.call("connect", args, as: Bool.self)
        }
        let rows = try await candidate.call("list", "", as: [PageSummary].self)
        let nodes = try await candidate.call("tree", "", as: [TreeNode].self)
        let taskData = try await candidate.call("tasks", "", as: TasksPayload.self)
        let cardData = try await candidate.call("flashcards", "", as: FlashcardsPayload.self)
        if space != nil { _ = try? await workspace.call("sync", "", as: Bool.self) }
        _ = try await workspace.call("stop", "", as: Bool.self)
        workspace = candidate
        attachSyncEvents(to: candidate)
        space = selected
        Self.saveWorkspace(selected)
        pages = sorted(rows)
        treeNodes = nodes
        inboxId = taskData.inboxId
        tasks = taskData.items
        flashcards = cardData.cards
        reviewTimes = cardData.times
        syncCardReminders()
        if let lastPrefs { _ = try? await candidate.call("settings", lastPrefs, as: Bool.self) }
        if selected != nil {
            Task { @MainActor in
                _ = try? await candidate.call("sync", "", as: Bool.self)
                if self.workspace === candidate { try? await self.refresh() }
            }
        }
    }

    private func attachSyncEvents(to ws: Workspace) {
        ws.events.syncApplied = { [weak self, weak ws] in
            guard let self, let ws, self.workspace === ws else { return }
            Task { @MainActor in
                if self.workspace === ws { try? await self.refresh() }
            }
        }
        ws.events.onWorkspaceMissing = { [weak self, weak ws] in
            guard let self, let ws, self.workspace === ws, let current = self.space else { return }
            Task { @MainActor in
                await self.handleRemoteWorkspaceDeleted(id: current.id, name: current.name)
            }
        }
    }

    func handleRemoteWorkspaceDeleted(id: String, name: String) async {
        guard space?.id == id else { return }
        try? await select(nil)
        deletedWorkspaceAlert = name
    }

    func updateWorkspaceName(_ name: String, for id: String) {
        guard let current = space, current.id == id else { return }
        let updated = ServerWorkspace(id: current.id, name: name, role: current.role)
        space = updated
        Self.saveWorkspace(updated)
    }

    func handleDeletedWorkspace(_ id: String) async throws {
        if space?.id == id {
            try await select(nil)
        }
    }

    func sync() async throws {
        try await refresh()
        if space != nil {
            _ = try await workspace.call("sync", "", as: Bool.self)
            try await refresh()
        }
    }

    func syncInBackground() async {
        try? await refresh()
        guard space != nil else { return }
        let active = workspace
        _ = try? await active.call("sync", "", as: Bool.self)
        if workspace === active { try? await refresh() }
    }

    private func sorted(_ rows: [PageSummary]) -> [PageSummary] {
        rows.sorted { ($0.modified, $0.id) > ($1.modified, $1.id) }
    }
    @Published var pages: [PageSummary] = []
    @Published var treeNodes: [TreeNode] = []
    @Published var tasks: [TaskItem] = []
    @Published var inboxId = ""
    @Published var flashcards: [FlashcardItem] = []
    @Published var reviewTimes: [Double] = []
    @Published var graph = GraphData(nodes: [], edges: [])
    @Published var trashedItems: [TrashedItem] = []
    @Published var ready = false
    @Published var startFailed = false
    @Published var problem: String?
    @Published var deletedWorkspaceAlert: String?
    private var starting = false
    private var lastPrefs: [String: Any]?

    func start() async {
        guard !ready, !starting else { return }
        startFailed = false
        starting = true
        defer { starting = false }
        if let saved = Self.loadSavedWorkspace(), ServerClient.shared.hasSession {
            do {
                let identity = try await resolvedIdentity()
                let candidate = Workspace(space: saved)
                try await candidate.start()
                let args: [String: Any] = ["ws": saved.id, "device": identity.device.id, "account": identity.account.id,
                    "writable": ["owner", "editor"].contains(saved.role)]
                _ = try await candidate.call("connect", args, as: Bool.self)
                let rows = try await candidate.call("list", "", as: [PageSummary].self)
                let nodes = try await candidate.call("tree", "", as: [TreeNode].self)
                let taskData = try await candidate.call("tasks", "", as: TasksPayload.self)
                let cardData = try await candidate.call("flashcards", "", as: FlashcardsPayload.self)
                workspace = candidate
                attachSyncEvents(to: candidate)
                space = saved
                pages = sorted(rows)
                treeNodes = nodes
                inboxId = taskData.inboxId
                tasks = taskData.items
                flashcards = cardData.cards
                reviewTimes = cardData.times
                syncCardReminders()
                if let lastPrefs { _ = try? await candidate.call("settings", lastPrefs, as: Bool.self) }
                ready = true
                Task { @MainActor in
                    _ = try? await candidate.call("sync", "", as: Bool.self)
                    if self.workspace === candidate { try? await self.refresh() }
                    if let remoteSpaces = try? await ServerClient.shared.workspaces() {
                        if let updated = remoteSpaces.first(where: { $0.id == saved.id }),
                           self.space?.id == saved.id {
                            self.space = updated
                            Self.saveWorkspace(updated)
                        } else if self.space?.id == saved.id {
                            await self.handleRemoteWorkspaceDeleted(id: saved.id, name: saved.name)
                        }
                    }
                }
                return
            } catch ServerError.unauthorized {
                Self.saveWorkspace(nil)
            } catch {
                // Fall back cleanly if restoring saved cloud workspace hits an unexpected local issue.
                if !ServerClient.shared.hasSession { Self.saveWorkspace(nil) }
            }
        }
        do {
            try await workspace.start()
            if !UserDefaults.standard.bool(forKey: "native-engine-imported-v1") {
                let drafts = try LegacyNotes.drafts()
                _ = try await workspace.call("import", drafts, as: Bool.self)
                UserDefaults.standard.set(true, forKey: "native-engine-imported-v1")
            }
            try await refresh()
            ready = true
        } catch { startFailed = true; problem = error.localizedDescription }
    }

    func refresh() async throws {
        pages = sorted(try await workspace.call("list", "", as: [PageSummary].self))
        treeNodes = try await workspace.call("tree", "", as: [TreeNode].self)
        let taskData = try await workspace.call("tasks", "", as: TasksPayload.self)
        inboxId = taskData.inboxId
        tasks = taskData.items
        let cardData = try await workspace.call("flashcards", "", as: FlashcardsPayload.self)
        flashcards = cardData.cards
        reviewTimes = cardData.times
        syncCardReminders()
        if let g = try? await workspace.call("graph", "", as: GraphData.self) {
            graph = g
        }
    }

    func loadGraph() async {
        if let g = try? await workspace.call("graph", "", as: GraphData.self) {
            graph = g
        }
    }

    func rateCard(_ cardId: String, grade: Int, durationMs: Int) async throws {
        let updated = try await workspace.call("rateCard", [
            "cardId": cardId,
            "grade": grade,
            "durationMs": durationMs,
        ] as [String: Any], as: FlashcardsPayload.self)
        flashcards = updated.cards
        reviewTimes = updated.times
        syncCardReminders()
        await syncInBackground()
    }

    private func syncCardReminders() {
        let enabled = UserDefaults.standard.object(forKey: "nevis.cardReminders") as? Bool ?? true
        CardReminderScheduler.shared.reschedule(cards: flashcards, enabled: enabled)
        syncWidgetSnapshot()
    }

    private func syncWidgetSnapshot() {
        let cal = Calendar.current
        let todayStart = cal.startOfDay(for: Date())
        let activeDays14: [Int] = (0..<14).map { offset in
            let dayOffset = 13 - offset
            guard let day = cal.date(byAdding: .day, value: -dayOffset, to: todayStart),
                  let next = cal.date(byAdding: .day, value: 1, to: day) else { return 0 }
            let startMs = day.timeIntervalSince1970 * 1000
            let endMs = next.timeIntervalSince1970 * 1000
            let editedPages = pages.filter { $0.modified >= startMs && $0.modified < endMs }.count
            let reviewed = reviewTimes.filter { $0 >= startMs && $0 < endMs }.count
            return editedPages + reviewed
        }
        let openTaskItems = tasks.filter { !$0.checked }
        let doneTasksCount = tasks.count - openTaskItems.count
        let dueCards = flashcards.filter(\.due)
        let cardList = (dueCards.isEmpty ? flashcards : dueCards).prefix(12).map {
            WidgetCardItem(id: $0.id, question: $0.question, answer: $0.answer, deckTitle: $0.deckTitle, due: $0.due)
        }
        let accent = UserDefaults.standard.string(forKey: "nevis.accent") ?? "#087f74"
        let prev = WidgetSnapshot.load()
        let snap = WidgetSnapshot(
            updatedAt: Date().timeIntervalSince1970,
            spaceName: space?.name,
            accentHex: accent.isEmpty ? "#087f74" : accent,
            totalPages: pages.count,
            openTasksCount: openTaskItems.count,
            doneTasksCount: doneTasksCount,
            dueCardsCount: dueCards.count,
            totalCardsCount: flashcards.count,
            activeDays14: activeDays14,
            recentNotes: pages.prefix(4).map { WidgetNoteItem(id: $0.id, title: $0.name, modified: $0.modified) },
            openTasks: openTaskItems.prefix(4).map { WidgetTaskItem(id: $0.id, text: $0.text, pageId: $0.pageId, pageTitle: $0.pageTitle) },
            cards: Array(cardList),
            cardIndex: prev?.cardIndex ?? 0,
            showingAnswer: prev?.showingAnswer ?? false,
            pendingToggledTaskIds: []
        )
        snap.save()
        WidgetCenter.shared.reloadAllTimelines()

        if let pending = prev?.pendingToggledTaskIds, !pending.isEmpty, ready {
            Task { @MainActor in
                for id in pending {
                    if let task = self.tasks.first(where: { $0.id == id && !$0.checked }) {
                        try? await self.toggleTask(task, checked: true)
                    }
                }
            }
        }
    }

    func toggleTask(_ item: TaskItem, checked: Bool) async throws {
        if let index = tasks.firstIndex(where: { $0.id == item.id }) {
            tasks[index].checked = checked
        }
        _ = try await workspace.call("toggleTask", [
            "pageId": item.pageId,
            "blockId": item.blockId,
            "checked": checked,
            "ordinal": item.ordinal,
        ] as [String: Any], as: Bool.self)
        await syncInBackground()
    }

    func addTask(_ text: String, pageId: String = "") async throws {
        _ = try await workspace.call("addTask", [
            "text": text,
            "pageId": pageId,
        ] as [String: Any], as: Bool.self)
        try await refresh()
        await syncInBackground()
    }

    func deleteTask(_ item: TaskItem) async throws {
        tasks.removeAll { $0.id == item.id }
        _ = try await workspace.call("deleteTask", [
            "pageId": item.pageId,
            "blockId": item.blockId,
            "ordinal": item.ordinal,
        ] as [String: Any], as: Bool.self)
        await syncInBackground()
    }

    func create(parent: String = "") async throws -> String {
        try await workspace.call("create", parent.isEmpty ? "" : ["parent": parent], as: String.self)
    }

    func createFolder(parent: String = "", title: String) async throws -> String {
        let id = try await workspace.call("createFolder", ["parent": parent, "title": title] as [String: Any], as: String.self)
        try await refresh()
        await syncInBackground()
        return id
    }

    func renameItem(id: String, title: String) async throws {
        _ = try await workspace.call("rename", ["id": id, "title": title] as [String: Any], as: Bool.self)
        try await refresh()
        await syncInBackground()
    }

    func moveItem(id: String, parent: String) async throws {
        _ = try await workspace.call("move", ["id": id, "parent": parent] as [String: Any], as: Bool.self)
        try await refresh()
        await syncInBackground()
    }

    func copyItem(id: String, parent: String) async throws -> String {
        let newId = try await workspace.call("copy", ["id": id, "parent": parent] as [String: Any], as: String.self)
        try await refresh()
        await syncInBackground()
        return newId
    }

    func trashItem(id: String) async throws {
        _ = try await workspace.call("trash", ["id": id] as [String: Any], as: Bool.self)
        try await refresh()
        await loadTrashed()
        await syncInBackground()
    }

    func loadTrashed() async {
        guard ready else { return }
        if let rows = try? await workspace.call("trashed", "", as: [TrashedItem].self) {
            trashedItems = rows
        }
    }

    func restoreItem(id: String) async throws {
        _ = try await workspace.call("restore", ["id": id] as [String: Any], as: Bool.self)
        try await refresh()
        await loadTrashed()
        await syncInBackground()
    }

    func purgeItem(id: String) async throws {
        _ = try await workspace.call("purge", ["id": id] as [String: Any], as: Bool.self)
        await loadTrashed()
        await syncInBackground()
    }

    func purgeAllTrashed() async throws {
        let ids = trashedItems.map(\.id)
        for id in ids {
            _ = try await workspace.call("purge", ["id": id] as [String: Any], as: Bool.self)
        }
        await loadTrashed()
        await syncInBackground()
    }

    func applyPreferences(_ prefs: AppPreferences) async {
        let payload = prefs.enginePayload
        lastPrefs = payload
        syncWidgetSnapshot()
        guard ready else { return }
        _ = try? await workspace.call("settings", payload, as: Bool.self)
    }

    // MARK: - Daily Note
    func openTodayNote(persian: Bool) async throws -> String {
        let now = Date()
        let gregFmt = DateFormatter()
        gregFmt.locale = Locale(identifier: "en_US_POSIX")
        gregFmt.dateFormat = "yyyy-MM-dd"
        let ymd = gregFmt.string(from: now)

        let title: String
        if persian {
            let pFmt = DateFormatter()
            pFmt.calendar = Calendar(identifier: .persian)
            pFmt.locale = Locale(identifier: "fa_IR")
            pFmt.dateFormat = "yyyy/MM/dd"
            title = pFmt.string(from: now)
        } else {
            title = ymd
        }

        for p in pages {
            let t = p.title.trimmingCharacters(in: CharacterSet.whitespacesAndNewlines)
            if t == title || t == ymd {
                let populated = (try? await workspace.call("ensureDailyTemplate", ["id": p.id, "title": title] as [String: Any], as: Bool.self)) ?? false
                if populated {
                    try? await refresh()
                    await syncInBackground()
                }
                return p.id
            }
        }

        let folderNames: Set<String> = ["یادداشت‌های روزانه", "Daily notes"]
        var folderId = ""
        for p in treeNodes {
            let t = p.title.trimmingCharacters(in: CharacterSet.whitespacesAndNewlines)
            if p.isFolder == true && folderNames.contains(t) { folderId = p.id; break }
        }
        if folderId.isEmpty {
            folderId = try await createFolder(parent: "", title: persian ? "یادداشت‌های روزانه" : "Daily notes")
        }

        let pageId = try await workspace.call("createDailyNote", ["parent": folderId, "title": title] as [String: Any], as: String.self)
        try await refresh()
        await syncInBackground()
        return pageId
    }

    // MARK: - Page Lock (Face ID / Touch ID)
    private static let lockedKey = "nevis.lockedPages"
    @Published private(set) var unlockedInSession: Set<String> = []

    private var lockedPageIDs: Set<String> {
        get { Set(UserDefaults.standard.stringArray(forKey: Self.lockedKey) ?? []) }
        set { UserDefaults.standard.set(Array(newValue), forKey: Self.lockedKey); objectWillChange.send() }
    }

    func isPageLocked(_ id: String) -> Bool { lockedPageIDs.contains(id) }
    func isPageUnlockedInSession(_ id: String) -> Bool { unlockedInSession.contains(id) }

    func setPageLocked(_ id: String, _ locked: Bool) {
        var set = lockedPageIDs
        if locked { set.insert(id); unlockedInSession.remove(id) }
        else { set.remove(id); unlockedInSession.insert(id) }
        lockedPageIDs = set
    }

    func unlockPageWithFaceID(_ id: String) async -> Bool {
        let context = LAContext()
        var err: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) else {
            unlockedInSession.insert(id)
            return true
        }
        do {
            let ok = try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: phrase("Unlock this locked page", "باز کردن قفل صفحه"))
            if ok { unlockedInSession.insert(id) }
            return ok
        } catch {
            return false
        }
    }

}

struct GraphNode: Codable, Identifiable {
    let id, title, icon: String
    let isFolder: Bool
    var name: String { title.isEmpty ? phrase("Untitled", "بدون عنوان") : title }
}

struct TrashedItem: Codable, Identifiable {
    let id, title, icon: String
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
