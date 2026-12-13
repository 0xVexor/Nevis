import AVFoundation
import PhotosUI
import SwiftUI
import WebKit

private struct EditorAccess: Decodable { let editable, editing: Bool }

struct DocumentScreen: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.scenePhase) private var phase
    let id: String
    @State var editing: Bool
    let onClose: (Bool) -> Void
    @State private var editable = false
    @State private var busy = true
    @State private var error: String?
    @State private var drag: CGFloat = 0
    @State private var showPhotoPicker = false
    @State private var pickedPhoto: PhotosPickerItem?
    @State private var showVoiceRecorder = false
    @State private var sheetBottomColor: Color? = nil
    @State private var exportingPDF = false

    var body: some View {
        GeometryReader { geo in
            let width = max(geo.size.width, 320)
            let dragFraction = min(1, Double(abs(drag) / width))
            ZStack {
                Color.black
                    .opacity(drag != 0 ? 0.20 * (1 - dragFraction) : 0)
                    .ignoresSafeArea()
                    .allowsHitTesting(false)

                let corner: CGFloat = drag != 0 ? 44 : 0
                VStack(spacing: 0) {
                    if !library.isPageLocked(id) || library.isPageUnlockedInSession(id) {
                        DSNavigationBar(onBack: { leave(targetX: Persian.active ? -width : width) }) {
                            if !busy {
                                HStack(spacing: 8) {
                                    Button {
                                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                        Task { await exportPDF() }
                                    } label: {
                                        Group {
                                            if exportingPDF {
                                                ProgressView()
                                                    .controlSize(.small)
                                            } else {
                                                Image(systemName: "arrow.down.doc")
                                                    .font(.subheadline.weight(.medium))
                                                    .foregroundStyle(.primary)
                                            }
                                        }
                                        .frame(width: 36, height: 36)
                                        .background(
                                            Paper.card.opacity(0.92),
                                            in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous)
                                        )
                                        .overlay(
                                            RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous)
                                                .strokeBorder(Paper.border, lineWidth: 0.7)
                                        )
                                    }
                                    .buttonStyle(.plain)
                                    .disabled(exportingPDF)
                                    .accessibilityLabel(phrase("Export PDF", "خروجی PDF"))

                                    if editable {
                                        if editing {
                                            Button {
                                                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                                Task {
                                                    do {
                                                        _ = try await action("done")
                                                    } catch {
                                                        self.error = error.localizedDescription
                                                    }
                                                }
                                            } label: {
                                                HStack(spacing: 5) {
                                                    Image(systemName: "checkmark")
                                                        .font(.caption.weight(.bold))
                                                    Text(phrase("Done", "ذخیره"))
                                                        .font(.subheadline.weight(.semibold))
                                                }
                                                .foregroundStyle(.white)
                                                .padding(.horizontal, 12)
                                                .frame(height: 36)
                                                .background(
                                                    prefs.accentColor,
                                                    in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous)
                                                )
                                            }
                                            .buttonStyle(.plain)
                                        } else {
                                            Button {
                                                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                                Task {
                                                    do {
                                                        _ = try await action("edit")
                                                    } catch {
                                                        self.error = error.localizedDescription
                                                    }
                                                }
                                            } label: {
                                                Image(systemName: "pencil")
                                                    .font(.subheadline.weight(.medium))
                                                    .foregroundStyle(prefs.accentColor)
                                                    .frame(width: 36, height: 36)
                                                    .background(
                                                        Paper.card.opacity(0.92),
                                                        in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous)
                                                    )
                                                    .overlay(
                                                        RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous)
                                                            .strokeBorder(Paper.border, lineWidth: 0.7)
                                                    )
                                            }
                                            .buttonStyle(.plain)
                                            .accessibilityLabel(phrase("Edit", "ویرایش"))
                                        }
                                    }
                                }
                            }
                        }
                    }

                    ZStack(alignment: .bottom) {
                        EditorSurface(web: library.workspace.web, drag: $drag, reduceMotion: prefs.reduceMotion, isBusy: { busy }, leave: { finalX in leave(targetX: finalX) })
                            .ignoresSafeArea(.container, edges: .bottom)

                    if library.isPageLocked(id) && !library.isPageUnlockedInSession(id) {
                        VStack(spacing: 14) {
                            Image(systemName: "lock.fill")
                                .font(.system(size: 32))
                                .foregroundStyle(prefs.accentColor)
                            Text(phrase("This page is locked", "این صفحه قفل است"))
                                .font(.title3.weight(.semibold))
                            Text(phrase("Use Face ID or your passcode to view and edit it.", "برای مشاهده یا ویرایش، با Face ID یا رمز دستگاه باز کنید."))
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                                .multilineTextAlignment(.center)
                            Button {
                                Task { _ = await library.unlockPageWithFaceID(id) }
                            } label: {
                                Label(phrase("Unlock with Face ID", "باز کردن با Face ID"), systemImage: "faceid")
                                    .font(.subheadline.weight(.semibold))
                                    .padding(.horizontal, 18)
                                    .padding(.vertical, 10)
                            }
                            .buttonStyle(.borderedProminent)
                        }
                        .padding(28)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(.ultraThinMaterial)
                        .task {
                            _ = await library.unlockPageWithFaceID(id)
                        }
                    }

                    if showVoiceRecorder {
                        VoiceRecorderOverlay(
                            onSave: { data, filename in
                                showVoiceRecorder = false
                                let b64 = data.base64EncodedString()
                                let dataUrl = "data:audio/mp4;base64," + b64
                                Task {
                                    _ = try? await library.workspace.call("insertAudio", ["dataUrl": dataUrl, "name": filename] as [String: Any], as: Bool.self)
                                }
                            },
                            onCancel: { showVoiceRecorder = false },
                            onError: { msg in
                                showVoiceRecorder = false
                                error = msg
                            }
                        )
                        .padding(.horizontal, 16)
                        .padding(.bottom, 16)
                    }

                    if let sheetBottomColor {
                        sheetBottomColor
                            .frame(height: max(0, geo.safeAreaInsets.bottom))
                            .frame(maxWidth: .infinity)
                            .offset(y: geo.safeAreaInsets.bottom)
                            .allowsHitTesting(false)
                    }

                    if busy {
                        ProgressView()
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .allowsHitTesting(false)
                    }
                    }
                }
                .background {
                    RoundedRectangle(cornerRadius: corner, style: .continuous)
                        .fill(Paper.canvas)
                        .shadow(color: .black.opacity(drag != 0 ? 0.16 * (1 - dragFraction * 0.5) : 0), radius: 18, x: drag >= 0 ? -4 : 4)
                        .ignoresSafeArea()
                }
                .offset(x: drag)
            }
        }
        .tint(prefs.accentColor)
        .onDisappear {
            library.workspace.web.evaluateJavaScript("window.__nevisHoldEdit = false", completionHandler: nil)
            library.workspace.events.accessChanged = nil
            library.workspace.events.pickImageRequested = nil
            library.workspace.events.recordVoiceRequested = nil
            library.workspace.events.sheetColorChanged = nil
            library.workspace.events.terminated = nil
        }
        .onChange(of: showPhotoPicker || showVoiceRecorder) { hold in
            library.workspace.web.evaluateJavaScript("window.__nevisHoldEdit = \(hold ? "true" : "false")", completionHandler: nil)
        }
        .task {
            library.workspace.events.accessChanged = { mayEdit, isEditing in editable = mayEdit; editing = isEditing }
            library.workspace.events.pickImageRequested = { showPhotoPicker = true }
            library.workspace.events.recordVoiceRequested = { showVoiceRecorder = true }
            library.workspace.events.sheetColorChanged = { sheetBottomColor = $0 }
            library.workspace.events.terminated = {
                editable = false
                error = phrase("The editor was interrupted. Open the page again to read the saved version.", "ویرایشگر بسته شد. برای دیدن آخرین نسخهٔ ذخیره‌شده، صفحه را دوباره باز کن.")
            }
            do {
                let access = try await library.workspace.call("open", ["id": id, "editing": editing, "lang": Persian.active ? "fa" : "en"] as [String: Any], as: EditorAccess.self)
                editable = access.editable
                editing = access.editing
            } catch { self.error = error.localizedDescription }
            busy = false
        }
        .onChange(of: phase) { phase in
            if phase != .active { Task { do { _ = try await action("flush") } catch { self.error = error.localizedDescription } } }
        }
        .alert(phrase("Document", "سند"), isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button(phrase("Leave", "خروج")) { onClose(false) }
            Button(phrase("Close", "بستن")) { error = nil }
        } message: { Text(error ?? "") }
        .photosPicker(isPresented: $showPhotoPicker, selection: $pickedPhoto, matching: .images)
        .onChange(of: pickedPhoto) { item in
            guard let item else { return }
            pickedPhoto = nil
            Task {
                guard let raw = try? await item.loadTransferable(type: Data.self),
                      let uiImage = UIImage(data: raw),
                      let dataUrl = Self.compressedDataUrl(uiImage) else { return }
                _ = try? await library.workspace.call("insertImage", ["dataUrl": dataUrl], as: Bool.self)
            }
        }
    }

    private static func compressedDataUrl(_ image: UIImage) -> String? {
        let maxEdge: CGFloat = 1400
        let size = image.size
        let scale = min(1, maxEdge / max(size.width, size.height, 1))
        let targetSize = CGSize(width: size.width * scale, height: size.height * scale)
        let renderer = UIGraphicsImageRenderer(size: targetSize)
        let resized = renderer.image { _ in image.draw(in: CGRect(origin: .zero, size: targetSize)) }
        guard let jpeg = resized.jpegData(compressionQuality: 0.82) else { return nil }
        return "data:image/jpeg;base64," + jpeg.base64EncodedString()
    }

    private func action(_ name: String) async throws -> Bool { try await library.workspace.call(name, "", as: Bool.self) }

    @MainActor
    private func exportPDF() async {
        guard !exportingPDF else { return }
        exportingPDF = true
        defer { exportingPDF = false }

        let titleRaw = (try? await library.workspace.web.evaluateJavaScript("document.getElementById('title')?.textContent?.trim() || ''") as? String) ?? ""
        let safeTitle = titleRaw
            .replacingOccurrences(of: "/", with: "-")
            .replacingOccurrences(of: ":", with: "-")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let fileName = (safeTitle.isEmpty ? "nevis-page" : String(safeTitle.prefix(48))) + ".pdf"

        let formatter = library.workspace.web.viewPrintFormatter()
        let renderer = UIPrintPageRenderer()
        renderer.addPrintFormatter(formatter, startingAtPageAt: 0)
        let a4 = CGRect(x: 0, y: 0, width: 595.2, height: 841.8)
        let printable = a4.insetBy(dx: 36, dy: 42)
        renderer.setValue(NSValue(cgRect: a4), forKey: "paperRect")
        renderer.setValue(NSValue(cgRect: printable), forKey: "printableRect")

        let data = NSMutableData()
        UIGraphicsBeginPDFContextToData(data, a4, nil)
        renderer.prepare(forDrawingPages: NSRange(location: 0, length: renderer.numberOfPages))
        for i in 0..<renderer.numberOfPages {
            UIGraphicsBeginPDFPage()
            renderer.drawPage(at: i, in: UIGraphicsGetPDFContextBounds())
        }
        UIGraphicsEndPDFContext()

        let url = FileManager.default.temporaryDirectory.appendingPathComponent(fileName)
        do {
            try data.write(to: url, options: .atomic)
            if let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
               let root = scene.windows.first(where: { $0.isKeyWindow })?.rootViewController ?? scene.windows.first?.rootViewController {
                var presenter: UIViewController = root
                while let next = presenter.presentedViewController { presenter = next }
                let vc = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                if let pop = vc.popoverPresentationController {
                    pop.sourceView = presenter.view
                    pop.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.maxY - 60, width: 1, height: 1)
                }
                presenter.present(vc, animated: true)
            }
        } catch {
            self.error = error.localizedDescription
        }
    }
    private func leave(targetX: CGFloat) {
        guard !busy else { return }
        busy = true
        let slideOff = prefs.reduceMotion ? 0 : 0.19
        if prefs.reduceMotion {
            drag = targetX
        } else {
            withAnimation(.easeOut(duration: slideOff)) { drag = targetX }
        }
        Task { @MainActor in
            defer { busy = false }
            do {
                async let closing: Bool = action("close")
                if slideOff > 0 {
                    try? await Task.sleep(nanoseconds: UInt64(slideOff * 1_000_000_000))
                }
                _ = try await closing
                onClose(true)
            } catch {
                withAnimation(prefs.reduceMotion ? nil : .spring(response: 0.24, dampingFraction: 0.86)) { drag = 0 }
                self.error = error.localizedDescription
            }
        }
    }
}

private struct EditorSurface: UIViewRepresentable {
    let web: WKWebView
    @Binding var drag: CGFloat
    let reduceMotion: Bool
    let isBusy: () -> Bool
    let leave: (CGFloat) -> Void
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIView(context: Context) -> WKWebView {
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        for side in [UIRectEdge.left, UIRectEdge.right] {
            let edge = UIScreenEdgePanGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.back(_:)))
            edge.edges = side
            edge.delegate = context.coordinator
            web.addGestureRecognizer(edge)
            context.coordinator.edges.append(edge)
        }
        return web
    }
    func updateUIView(_ uiView: WKWebView, context: Context) { context.coordinator.owner = self }
    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        for edge in coordinator.edges { uiView.removeGestureRecognizer(edge) }
    }
    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var owner: EditorSurface
        var edges: [UIScreenEdgePanGestureRecognizer] = []
        private let haptic = UIImpactFeedbackGenerator(style: .light)
        init(_ owner: EditorSurface) { self.owner = owner }
        func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
            false
        }
        @objc func back(_ gesture: UIScreenEdgePanGestureRecognizer) {
            let fromRight = gesture.edges == .right
            let width = max(owner.web.bounds.width, 320)
            let rawX = gesture.translation(in: owner.web.window).x
            let distance = max(0, fromRight ? -rawX : rawX)
            switch gesture.state {
            case .began:
                haptic.prepare()
            case .changed:
                owner.drag = fromRight ? -distance : distance
            case .ended, .cancelled, .failed:
                let rawV = gesture.velocity(in: owner.web.window).x
                let velocity = fromRight ? -rawV : rawV
                let commit = gesture.state == .ended && !owner.isBusy() && (distance > width * 0.26 || (distance > 28 && velocity > 420))
                if commit {
                    haptic.impactOccurred()
                    owner.leave(fromRight ? -width : width)
                } else {
                    withAnimation(owner.reduceMotion ? nil : .spring(response: 0.24, dampingFraction: 0.86)) { owner.drag = 0 }
                }
            default: break
            }
        }
    }
}

struct VoiceRecorderOverlay: View {
    @EnvironmentObject private var prefs: AppPreferences
    let onSave: (Data, String) -> Void
    let onCancel: () -> Void
    let onError: (String) -> Void
    @State private var recorder: AVAudioRecorder?
    @State private var fileURL: URL?
    @State private var seconds = 0
    @State private var paused = false
    @State private var timer: Timer?
    @State private var meterTimer: Timer?
    @State private var levels: [CGFloat] = Array(repeating: 0.16, count: 24)

    var body: some View {
        VStack(spacing: 12) {
            HStack(spacing: 12) {
                RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous)
                    .fill(prefs.accentColor.opacity(0.14))
                    .frame(width: 36, height: 36)
                    .overlay(
                        Image(systemName: paused ? "pause.fill" : "mic.fill")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(prefs.accentColor)
                    )

                VStack(alignment: .leading, spacing: 2) {
                    Text(paused ? phrase("Paused", "متوقف") : phrase("Recording…", "در حال ضبط…"))
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                    HStack(spacing: 6) {
                        Circle()
                            .fill(paused ? Color.secondary.opacity(0.45) : Color(red: 0.83, green: 0.29, blue: 0.23))
                            .frame(width: 7, height: 7)
                        Text(phrase("Voice note", "یادداشت صوتی"))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                Spacer()
                Text(String(format: "%02d:%02d", seconds / 60, seconds % 60))
                    .font(.subheadline.weight(.semibold).monospacedDigit())
                    .foregroundStyle(.primary)
            }

            HStack(spacing: 3) {
                ForEach(Array(levels.enumerated()), id: \.offset) { _, lvl in
                    RoundedRectangle(cornerRadius: min(prefs.smallRadius, 3), style: .continuous)
                        .fill(prefs.accentColor.opacity(paused ? 0.35 : 0.9))
                        .frame(maxWidth: .infinity)
                        .frame(height: max(4, 22 * lvl))
                }
            }
            .frame(height: 24)
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

            HStack(spacing: 8) {
                Button {
                    togglePause()
                } label: {
                    Label(paused ? phrase("Resume", "ادامه") : phrase("Pause", "توقف"), systemImage: paused ? "play.fill" : "pause.fill")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.primary)
                        .frame(maxWidth: .infinity)
                        .frame(height: 36)
                        .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                }
                .buttonStyle(.plain)

                Button {
                    cleanup(deleteFile: true)
                    onCancel()
                } label: {
                    Text(phrase("Cancel", "لغو"))
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 14)
                        .frame(height: 36)
                        .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                }
                .buttonStyle(.plain)

                Button {
                    stopAndSave()
                } label: {
                    Label(phrase("Save", "ذخیره"), systemImage: "checkmark")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 16)
                        .frame(height: 36)
                        .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                }
                .buttonStyle(.plain)
            }
        }
        .padding(14)
        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.8))
        .shadow(color: .black.opacity(0.08), radius: 12, y: 4)
        .onAppear { startRecording() }
        .onDisappear { cleanup(deleteFile: false) }
    }

    private func togglePause() {
        guard let rec = recorder else { return }
        if paused {
            rec.record()
            paused = false
        } else {
            rec.pause()
            paused = true
        }
    }

    private func startRecording() {
        let session = AVAudioSession.sharedInstance()
        session.requestRecordPermission { granted in
            DispatchQueue.main.async {
                guard granted else {
                    onError(phrase("Microphone access was denied.", "دسترسی به میکروفن داده نشد."))
                    return
                }
                do {
                    try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
                    try session.setActive(true)
                    let url = FileManager.default.temporaryDirectory.appendingPathComponent("voice-\(UUID().uuidString).m4a")
                    let settings: [String: Any] = [
                        AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
                        AVSampleRateKey: 44100,
                        AVNumberOfChannelsKey: 1,
                        AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue
                    ]
                    let rec = try AVAudioRecorder(url: url, settings: settings)
                    rec.isMeteringEnabled = true
                    rec.record()
                    recorder = rec
                    fileURL = url
                    timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in
                        if !paused { seconds += 1 }
                    }
                    meterTimer = Timer.scheduledTimer(withTimeInterval: 0.08, repeats: true) { _ in
                        guard !paused, let r = recorder else { return }
                        r.updateMeters()
                        let power = r.averagePower(forChannel: 0)
                        let norm = max(0.16, min(1.0, CGFloat((power + 50) / 45)))
                        levels = Array(levels.dropFirst()) + [norm]
                    }
                } catch {
                    onError(error.localizedDescription)
                }
            }
        }
    }

    private func stopAndSave() {
        timer?.invalidate(); timer = nil
        meterTimer?.invalidate(); meterTimer = nil
        recorder?.stop(); recorder = nil
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        try? AVAudioSession.sharedInstance().setActive(true)
        guard let url = fileURL, let data = try? Data(contentsOf: url) else {
            onCancel()
            return
        }
        try? FileManager.default.removeItem(at: url)
        fileURL = nil
        let fmt = DateFormatter()
        fmt.locale = Locale(identifier: "en_US_POSIX")
        fmt.dateFormat = "yyyy-MM-dd-HH-mm-ss"
        onSave(data, "voice-note-\(fmt.string(from: Date())).m4a")
    }

    private func cleanup(deleteFile: Bool) {
        timer?.invalidate(); timer = nil
        meterTimer?.invalidate(); meterTimer = nil
        recorder?.stop(); recorder = nil
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        if deleteFile, let url = fileURL {
            try? FileManager.default.removeItem(at: url)
            fileURL = nil
        }
    }
}
