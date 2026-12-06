import SwiftUI

private struct EditorAccessDummy: Decodable { let editable, editing: Bool }

struct Home: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    @Namespace private var tabHighlight
    @State private var tab = 0
    @State private var search = ""
    @State private var account = false
    @State private var settings = false
    @State private var flashcards = false
    @State private var showTasks = false
    @State private var showGraph = false
    @State private var showTrash = false
    @State private var showWorkspaceMenu = false
    @State private var showQuickVoice = false
    @State private var showNewSheet = false
    @State private var actionPage: PageSummary? = nil
    @State private var confirmTrashPage: PageSummary? = nil
    @State private var document: PageRoute?
    @State private var opening = false
    @State private var dockDragX: CGFloat? = nil
    @State private var dockHovered: Int? = nil
    @State private var dockFrames: [Int: CGRect] = [:]
    @State private var pendingURL: URL? = nil
    @State private var widgetCardSheet: WidgetCardSheet? = nil
    @State private var showLaunchSplash = true
    @State private var splashAnimated = false
    @State private var featherProgress: CGFloat = 0
    @State private var shaftProgress: CGFloat = 0
    @State private var wordmarkShown = false
    @State private var splashMinElapsed = false

    private var greeting: String {
        let hour = Calendar.current.component(.hour, from: Date())
        if hour < 12 { return phrase("Good morning", "صبح بخیر") }
        if hour < 18 { return phrase("Good afternoon", "عصر بخیر") }
        return phrase("Good evening", "شب بخیر")
    }

    private var todayLabel: String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: Persian.active ? "fa_IR" : "en_US")
        if Persian.active { formatter.calendar = Calendar(identifier: .persian) }
        formatter.dateFormat = Persian.active ? "EEEE d MMMM" : "EEEE, MMM d"
        return formatter.string(from: Date())
    }

    private var recentWeekCount: Int {
        let weekAgo = Date().timeIntervalSince1970 * 1000 - 7 * 24 * 60 * 60 * 1000
        return library.pages.filter { $0.modified >= weekAgo }.count
    }

    var body: some View {
        ZStack {
            NavigationStack {
                ZStack(alignment: .top) {
                Paper.backdrop.ignoresSafeArea()
                RadialGradient(
                    colors: [prefs.accentColor.opacity(0.16), prefs.accentColor.opacity(0.04), .clear],
                    center: .topLeading,
                    startRadius: 10,
                    endRadius: 340
                )
                .ignoresSafeArea()

                VStack(spacing: 0) {
                    homeTopBar
                    Group {
                        if !library.ready {
                            if !library.startFailed {
                                VStack(spacing: 12) {
                                    ProgressView()
                                    Text(phrase("Opening your notebook…", "در حال باز کردن دفترچه…"))
                                        .font(.subheadline)
                                        .foregroundStyle(.secondary)
                                }
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                            } else {
                                VStack(spacing: 14) {
                                    Image(systemName: "exclamationmark.icloud")
                                        .font(.largeTitle)
                                        .foregroundStyle(.secondary)
                                    Button(phrase("Reload workspace", "بازکردن دوبارهٔ فضای کاری")) {
                                        Task { await library.start() }
                                    }
                                    .buttonStyle(.borderedProminent)
                                }
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                            }
                        } else {
                            TabView(selection: $tab) {
                                home.tag(0)
                                pages.tag(1)
                                FilesScreen { id, editing in
                                    presentDocument(id: id, editing: editing)
                                }
                                .tag(2)
                            }
                            .tabViewStyle(.page(indexDisplayMode: .never))
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .overlay(alignment: .bottom) { if library.ready { navigation } }
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(isPresented: $showGraph) {
                GraphScreen { id, editing in
                    presentDocument(id: id, editing: editing)
                }
                .preferredColorScheme(prefs.colorScheme)
            }
            .navigationDestination(isPresented: $showTasks) {
                TasksScreen { id, editing in
                    presentDocument(id: id, editing: editing)
                }
                .preferredColorScheme(prefs.colorScheme)
            }
            .navigationDestination(isPresented: $flashcards) {
                FlashcardsScreen { id, editing in
                    presentDocument(id: id, editing: editing)
                }
                .preferredColorScheme(prefs.colorScheme)
            }
        }
        .disabled(opening || document != nil)
        .sheet(isPresented: $account) { AccountSheet().tint(prefs.accentColor).preferredColorScheme(prefs.colorScheme) }
        .sheet(isPresented: $settings) { SettingsSheet().tint(prefs.accentColor).preferredColorScheme(prefs.colorScheme) }
        .sheet(isPresented: $showTrash) {
            TrashScreen()
                .tint(prefs.accentColor)
                .preferredColorScheme(prefs.colorScheme)
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
        }
        .sheet(isPresented: $showWorkspaceMenu) {
            WorkspaceMenuSheet(
                onSync: library.space != nil ? { Task { await reload() } } : nil,
                onAccount: { DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { account = true } },
                onGraph: { DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { showGraph = true } },
                onTrash: { DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { showTrash = true } },
                onSettings: { DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { settings = true } }
            )
            .tint(prefs.accentColor)
            .preferredColorScheme(prefs.colorScheme)
            .presentationDetents([.height(library.space != nil ? 410 : 356), .medium])
            .presentationDragIndicator(.visible)
        }
        .sheet(item: $widgetCardSheet) { sheet in
            FlashcardReviewModal(title: sheet.title, initialCards: sheet.cards) { pageId in
                widgetCardSheet = nil
                presentDocument(id: pageId, editing: library.writable)
            }
            .tint(prefs.accentColor)
            .preferredColorScheme(prefs.colorScheme)
        }
        .alert(phrase("Workspace unavailable", "خطا در فضای کاری"), isPresented: Binding(
            get: { library.problem != nil }, set: { if !$0 { library.problem = nil } })) {
            Button(phrase("Retry", "تلاش دوباره")) {
                Task { if library.ready { await reload() } else { await library.start() } }
            }
        } message: { Text(library.problem ?? "") }
        .alert(phrase("Workspace deleted", "فضای کاری حذف شد"), isPresented: Binding(
            get: { library.deletedWorkspaceAlert != nil },
            set: { if !$0 { library.deletedWorkspaceAlert = nil } }
        )) {
            Button(phrase("OK", "باشه")) { library.deletedWorkspaceAlert = nil }
        } message: {
            Text(phrase(
                "“\(library.deletedWorkspaceAlert ?? "")” was deleted on another device. Switched back to your device workspace.",
                "«\(library.deletedWorkspaceAlert ?? "")» از دستگاه دیگری حذف شده است. به فضای کاری دستگاه بازگشتید."
            ))
        }
        .onChange(of: library.deletedWorkspaceAlert) { name in
            if name != nil { document = nil }
        }
        .onReceive(CardReminderScheduler.shared.$openFlashcardsRequested) { requested in
            guard requested else { return }
            CardReminderScheduler.shared.openFlashcardsRequested = false
            flashcards = true
        }
        .onReceive(CardReminderScheduler.shared.$openTasksRequested) { requested in
            guard requested else { return }
            CardReminderScheduler.shared.openTasksRequested = false
            showTasks = true
        }
        .onOpenURL { url in
            guard url.scheme == "nevis" else { return }
            if !library.ready {
                pendingURL = url
                return
            }
            handleDeepLink(url)
        }
        .onChange(of: library.ready) { ready in
            if ready && splashMinElapsed {
                withAnimation(prefs.reduceMotion ? nil : .easeOut(duration: 0.45)) {
                    showLaunchSplash = false
                }
            }
            guard ready, let url = pendingURL else { return }
            pendingURL = nil
            handleDeepLink(url)
        }
        .onAppear {
            if prefs.reduceMotion {
                splashAnimated = true
                featherProgress = 1
                shaftProgress = 1
                wordmarkShown = true
                splashMinElapsed = true
                if library.ready { showLaunchSplash = false }
            } else {
                withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.45)) {
                    splashAnimated = true
                }
                withAnimation(.timingCurve(0.4, 0, 0.2, 1, duration: 0.85).delay(0.15)) {
                    featherProgress = 1
                }
                withAnimation(.timingCurve(0.4, 0, 0.2, 1, duration: 0.80).delay(0.55)) {
                    shaftProgress = 1
                }
                withAnimation(.easeOut(duration: 0.50).delay(1.00)) {
                    wordmarkShown = true
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.65) {
                    splashMinElapsed = true
                    if library.ready && showLaunchSplash {
                        withAnimation(.easeOut(duration: 0.45)) {
                            showLaunchSplash = false
                        }
                    }
                }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 3.2) {
                if showLaunchSplash {
                    withAnimation(prefs.reduceMotion ? nil : .easeOut(duration: 0.4)) {
                        showLaunchSplash = false
                    }
                }
            }
        }

            if showLaunchSplash {
                ZStack {
                    Paper.canvas.ignoresSafeArea()
                    RadialGradient(
                        colors: [prefs.accentColor.opacity(0.14), prefs.accentColor.opacity(0.03), .clear],
                        center: .center,
                        startRadius: 10,
                        endRadius: 280
                    )
                    .ignoresSafeArea()

                    VStack(spacing: 14) {
                        ZStack {
                            QuillFeatherShape()
                                .trim(from: 0, to: featherProgress)
                                .stroke(prefs.accentColor, style: StrokeStyle(lineWidth: 5.25, lineCap: .round, lineJoin: .round))
                            QuillShaftShape()
                                .trim(from: 0, to: shaftProgress)
                                .stroke(prefs.accentColor, style: StrokeStyle(lineWidth: 5.25, lineCap: .round, lineJoin: .round))
                        }
                        .frame(width: 84, height: 84)
                        .scaleEffect(splashAnimated ? 1 : 0.86)
                        .opacity(splashAnimated ? 1 : 0)

                        HStack(spacing: 0) {
                            Text(phrase("Nevis", "نویس"))
                                .font(.system(size: 26, weight: .semibold, design: .default))
                                .foregroundStyle(.primary)
                            Text(".")
                                .font(.system(size: 32, weight: .bold, design: .default))
                                .foregroundStyle(prefs.accentColor)
                        }
                        .opacity(wordmarkShown ? 1 : 0)
                        .offset(y: wordmarkShown ? 0 : 6)
                    }
                }
                .transition(.opacity)
                .zIndex(20)
                .allowsHitTesting(false)
            }

            if let draft = document {
                DocumentScreen(id: draft.id, editing: draft.editing) { immediate in
                    let dismissDoc = {
                        document = nil
                        Task { await library.syncInBackground() }
                    }
                    if immediate || prefs.reduceMotion {
                        var tx = Transaction()
                        tx.disablesAnimations = true
                        withTransaction(tx) { dismissDoc() }
                    } else {
                        withAnimation(.spring(response: 0.28, dampingFraction: 0.90)) { dismissDoc() }
                    }
                }
                .id(draft.id)
                .preferredColorScheme(prefs.colorScheme)
                .transition(prefs.reduceMotion ? .opacity : .move(edge: .trailing))
                .zIndex(10)
            }
        }
    }

    private var homeTopBar: some View {
        HStack(spacing: 10) {
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                showWorkspaceMenu = true
            } label: {
                HStack(spacing: 7) {
                    Image("Quill")
                        .renderingMode(.template)
                        .resizable()
                        .scaledToFit()
                        .foregroundStyle(prefs.accentColor)
                        .frame(width: 19, height: 19)
                    Text(library.space?.name ?? phrase("On my iPhone", "روی آیفون من"))
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    Image(systemName: "chevron.down")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.secondary)
                }
                .padding(.horizontal, 11)
                .padding(.vertical, 8)
                .background(Paper.card.opacity(0.9), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
            }
            .buttonStyle(.plain)

            Spacer(minLength: 8)

            HStack(spacing: 8) {
                if library.writable {
                    topBarIconButton("mic", label: phrase("Voice note", "یادداشت صوتی")) {
                        showQuickVoice.toggle()
                    }
                    topBarIconButton("calendar.badge.plus", label: phrase("Today's note", "یادداشت امروز")) {
                        Task {
                            do {
                                let id = try await library.openTodayNote(persian: Persian.active)
                                presentDocument(id: id, editing: true)
                            } catch {
                                library.problem = error.localizedDescription
                            }
                        }
                    }
                }
                topBarIconButton("point.3.connected.trianglepath.dotted", label: phrase("Graph", "گراف")) {
                    showGraph = true
                }
                topBarIconButton("magnifyingglass", label: phrase("Search pages", "جست‌وجوی صفحه‌ها")) {
                    withAnimation(prefs.reduceMotion ? nil : .spring(response: 0.24, dampingFraction: 0.76)) {
                        tab = 1
                    }
                }
                topBarIconButton("gearshape", label: phrase("Settings", "تنظیمات")) {
                    settings = true
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 6)
    }

    private func topBarIconButton(_ symbol: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(.primary)
                .frame(width: 36, height: 36)
                .background(Paper.card.opacity(0.9), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private var home: some View {
        let latest = library.pages.first
        let title = latest?.name ?? phrase("Write your first page", "اولین صفحه‌ات را بنویس")
        let recents = Array(library.pages.dropFirst().prefix(8))
        return ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if showQuickVoice {
                    VoiceRecorderOverlay(
                        onSave: { data, filename in
                            showQuickVoice = false
                            let b64 = data.base64EncodedString()
                            let dataUrl = "data:audio/mp4;base64," + b64
                            Task {
                                do {
                                    let title = phrase("Voice note", "یادداشت صوتی")
                                    let id = try await library.workspace.call("create", ["parent": "", "title": title] as [String: Any], as: String.self)
                                    _ = try await library.workspace.call("open", ["id": id, "editing": true, "lang": Persian.active ? "fa" : "en"] as [String: Any], as: EditorAccessDummy.self)
                                    _ = try? await library.workspace.call("insertAudio", ["dataUrl": dataUrl, "name": filename] as [String: Any], as: Bool.self)
                                    _ = try? await library.workspace.call("close", "", as: Bool.self)
                                    try await library.refresh()
                                    await library.syncInBackground()
                                    presentDocument(id: id, editing: true)
                                } catch {
                                    library.problem = error.localizedDescription
                                }
                            }
                        },
                        onCancel: { showQuickVoice = false },
                        onError: { msg in showQuickVoice = false; library.problem = msg }
                    )
                }
                HStack(alignment: .center) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(todayLabel)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(prefs.accentColor)
                        Text(greeting)
                            .font(.system(size: 31, weight: .bold))
                            .tracking(-0.4)
                    }
                    Spacer()
                    if let space = library.space {
                        Button { account = true } label: {
                            HStack(spacing: 5) {
                                Image(systemName: "icloud.fill")
                                    .font(.caption2)
                                Text(space.name)
                                    .font(.caption.weight(.semibold))
                                    .lineLimit(1)
                            }
                            .foregroundStyle(prefs.accentColor)
                            .padding(.horizontal, 11)
                            .padding(.vertical, 6)
                            .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        }
                    }
                }
                .padding(.top, 6)

                Button { open(latest) } label: {
                    ZStack(alignment: .topTrailing) {
                        Image("Quill")
                            .renderingMode(.template)
                            .resizable()
                            .scaledToFit()
                            .foregroundStyle(prefs.accentColor)
                            .frame(width: 92, height: 92)
                            .opacity(0.08)
                            .padding(.top, 14)
                            .padding(.trailing, 14)

                        VStack(alignment: .leading, spacing: 12) {
                            HStack(spacing: 8) {
                                Label(phrase("Continue writing", "ادامهٔ نوشتن"), systemImage: "bookmark.fill")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(prefs.accentColor)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 5)
                                    .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                                Spacer()
                                if let latest {
                                    Text(Date(timeIntervalSince1970: latest.modified / 1000), style: .relative)
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                }
                            }

                            HStack(spacing: 10) {
                                if prefs.showIcons, let icon = latest?.icon, !icon.isEmpty {
                                    PageIconView(icon: icon, fallback: "doc.text.fill", boxSize: 34, cornerRadius: prefs.smallRadius)
                                }
                                Text(title)
                                    .font(.title2.bold())
                                    .foregroundStyle(.primary)
                                    .lineLimit(2)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .contentDirection(title)
                            }

                            if let preview = latest?.preview, !preview.isEmpty {
                                Text(preview)
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(3)
                                    .lineSpacing(3)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .contentDirection(preview)
                            } else {
                                Text(phrase("Your calm desk for notes, ideas, and structured thinking.", "میز آرام یادداشت‌ها، ایده‌ها و نوشته‌های شما."))
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                            }

                            HStack {
                                if recentWeekCount > 0 {
                                    HStack(spacing: 5) {
                                        Circle().fill(prefs.accentColor).frame(width: 6, height: 6)
                                        Text(phrase("\(recentWeekCount) active this week", "\(recentWeekCount) سند فعال این هفته"))
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                    }
                                }
                                Spacer()
                                HStack(spacing: 6) {
                                    Text(library.pages.isEmpty ? phrase("New page", "صفحهٔ جدید") : phrase("Keep writing", "ادامه بده"))
                                        .font(.subheadline.weight(.semibold))
                                    Image(systemName: "arrow.forward")
                                        .font(.caption.weight(.bold))
                                }
                                .foregroundStyle(prefs.accentColor)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 8)
                                .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(prefs.accentColor.opacity(0.24), lineWidth: 0.7))
                            }
                            .padding(.top, 4)
                        }
                        .padding(18)
                    }
                    .background(
                        LinearGradient(
                            colors: [Paper.card, prefs.accentColor.opacity(0.025)],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )
                    .clipShape(RoundedRectangle(cornerRadius: prefs.cardRadius))
                    .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius).strokeBorder(Paper.border, lineWidth: 0.8))
                    .shadow(color: .black.opacity(0.04), radius: 12, y: 5)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("continue")

                LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                    if library.writable {
                        actionTile(
                            title: phrase("Quick note", "یادداشت سریع"),
                            subtitle: phrase("Start blank", "شروع فوری"),
                            icon: "square.and.pencil",
                            tint: prefs.accentColor
                        ) { open(nil) }
                    }
                    let openTasks = library.tasks.filter { !$0.checked }.count
                    actionTile(
                        title: phrase("Tasks", "کارها"),
                        subtitle: openTasks > 0
                            ? phrase("\(openTasks) open", "\(openTasks) کار باز")
                            : phrase("Inbox & lists", "چک‌لیست و کارها"),
                        icon: "checklist",
                        tint: .green
                    ) { showTasks = true }
                    let dueCards = library.flashcards.filter(\.due).count
                    actionTile(
                        title: phrase("Flashcards", "فلش‌کارت‌ها"),
                        subtitle: dueCards > 0
                            ? phrase("\(dueCards) due", "\(dueCards) در انتظار")
                            : (library.flashcards.isEmpty
                               ? phrase("From toggles", "از بلوک‌های بازشو")
                               : phrase("\(library.flashcards.count) cards", "\(library.flashcards.count) کارت")),
                        icon: "rectangle.on.rectangle.angled",
                        tint: .purple
                    ) { flashcards = true }
                    if !library.writable {
                        actionTile(
                            title: phrase("Pages", "صفحه‌ها"),
                            subtitle: phrase("\(library.pages.count) notes", "\(library.pages.count) یادداشت"),
                            icon: "doc.text.fill",
                            tint: .blue
                        ) { tab = 1 }
                    }
                    actionTile(
                        title: phrase("Files", "فایل‌ها"),
                        subtitle: phrase("\(library.treeNodes.count) items", "\(library.treeNodes.count) مورد"),
                        icon: "folder.fill",
                        tint: .orange
                    ) { tab = 2 }
                }

                homeActivityCard

                if !recents.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text(phrase("Recent pages", "صفحه‌های اخیر"))
                                .font(.headline)
                            Spacer()
                            Button {
                                UISelectionFeedbackGenerator().selectionChanged()
                                tab = 1
                            } label: {
                                HStack(spacing: 4) {
                                    Text(phrase("See all", "همه"))
                                    Image(systemName: Persian.active ? "chevron.left" : "chevron.right")
                                        .font(.caption2.weight(.bold))
                                }
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(prefs.accentColor)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                            }
                            .buttonStyle(.plain)
                        }

                        VStack(spacing: 0) {
                            let visibleRecents = Array(recents.prefix(5))
                            ForEach(Array(visibleRecents.enumerated()), id: \.element.id) { index, page in
                                Button { open(page) } label: {
                                    HStack(spacing: 12) {
                                        PageIconView(icon: prefs.showIcons ? page.icon : nil, fallback: "doc.text.fill", boxSize: 38, cornerRadius: prefs.smallRadius)

                                        VStack(alignment: .leading, spacing: 3) {
                                            Text(page.name)
                                                .font(.subheadline.weight(.semibold))
                                                .foregroundStyle(.primary)
                                                .lineLimit(1)
                                                .frame(maxWidth: .infinity, alignment: .leading)
                                                .contentDirection(page.name)

                                            if !page.preview.isEmpty {
                                                Text(page.preview)
                                                    .font(.caption)
                                                    .foregroundStyle(.secondary)
                                                    .lineLimit(1)
                                                    .frame(maxWidth: .infinity, alignment: .leading)
                                                    .contentDirection(page.preview)
                                            }
                                        }

                                        Text(Date(timeIntervalSince1970: page.modified / 1000), style: .relative)
                                            .font(.caption2.weight(.medium))
                                            .foregroundStyle(.secondary)
                                            .padding(.horizontal, 8)
                                            .padding(.vertical, 4)
                                            .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: max(5, prefs.smallRadius * 0.65), style: .continuous))

                                        Image(systemName: Persian.active ? "chevron.left" : "chevron.right")
                                            .font(.caption2.weight(.semibold))
                                            .foregroundStyle(.tertiary)
                                    }
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 11)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)

                                if index < visibleRecents.count - 1 {
                                    Divider().padding(.leading, 64)
                                }
                            }
                        }
                        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                    }
                }
            }
            .padding(.horizontal, 18)
            .padding(.top, 6)
            .padding(.bottom, 26)
        }
    }

    private var homeActivityCard: some View {
        let cal = Calendar.current
        let todayStart = cal.startOfDay(for: Date())
        let counts: [Int] = (0..<14).map { offset in
            let dayOffset = 13 - offset
            guard let day = cal.date(byAdding: .day, value: -dayOffset, to: todayStart),
                  let next = cal.date(byAdding: .day, value: 1, to: day) else { return 0 }
            let startMs = day.timeIntervalSince1970 * 1000
            let endMs = next.timeIntervalSince1970 * 1000
            let editedPages = library.pages.filter { $0.modified >= startMs && $0.modified < endMs }.count
            let reviewed = library.reviewTimes.filter { $0 >= startMs && $0 < endMs }.count
            return editedPages + reviewed
        }
        let maxCount = max(1, counts.max() ?? 1)
        let activeDays = counts.filter { $0 > 0 }.count

        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label(phrase("14-day activity", "فعالیت ۱۴ روز گذشته"), systemImage: "chart.bar.fill")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(prefs.accentColor)
                Spacer()
                Text(phrase("\(activeDays) active days", "\(activeDays) روز فعال"))
                    .font(.caption2.weight(.medium))
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }

            HStack(alignment: .bottom, spacing: 5) {
                ForEach(Array(counts.enumerated()), id: \.offset) { idx, count in
                    let isToday = idx == 13
                    let fraction = count == 0 ? 0.14 : max(0.24, CGFloat(count) / CGFloat(maxCount))
                    RoundedRectangle(cornerRadius: 4, style: .continuous)
                        .fill(count > 0 ? prefs.accentColor.opacity(isToday ? 1.0 : 0.42 + 0.48 * fraction) : Paper.border.opacity(0.65))
                        .frame(maxWidth: .infinity)
                        .frame(height: 30 * fraction)
                }
            }
            .frame(height: 32, alignment: .bottom)
        }
        .padding(14)
        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
    }

    private func actionTile(title: String, subtitle: String, icon: String, tint: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 11) {
                Image(systemName: icon)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(tint)
                    .frame(width: 36, height: 36)
                    .background(tint.opacity(0.13), in: RoundedRectangle(cornerRadius: prefs.smallRadius))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Spacer(minLength: 0)
            }
            .padding(12)
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.tileRadius))
            .overlay(RoundedRectangle(cornerRadius: prefs.tileRadius).strokeBorder(Paper.border, lineWidth: 0.7))
        }
        .buttonStyle(.plain)
    }

    private func recentRow(_ page: PageSummary) -> some View {
        Button { open(page) } label: {
            HStack(spacing: 12) {
                PageIconView(icon: prefs.showIcons ? page.icon : nil, fallback: "doc.text", boxSize: 36, cornerRadius: prefs.smallRadius)
                VStack(alignment: .leading, spacing: 3) {
                    Text(page.name)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentDirection(page.name)
                    if !page.preview.isEmpty {
                        Text(page.preview)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .contentDirection(page.preview)
                    } else {
                        Text(Date(timeIntervalSince1970: page.modified / 1000), style: .relative)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                Image(systemName: "chevron.forward")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(.tertiary)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var pages: some View {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        let matches = library.pages.filter { query.isEmpty || $0.name.localizedStandardContains(query) || $0.preview.localizedStandardContains(query) }
        return VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .center) {
                Text(phrase("Pages", "صفحه‌ها"))
                    .font(.largeTitle.bold())
                Spacer()
                Button { showTrash = true } label: {
                    Label(phrase("Trash", "سطل زباله"), systemImage: "trash")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 20)
            .padding(.top, 12)

            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField(phrase("Search pages", "جست‌وجوی صفحه‌ها"), text: $search)
                    .accessibilityIdentifier("search")
                    .contentDirection(search)
                if !search.isEmpty {
                    Button { search = "" } label: { Image(systemName: "xmark.circle.fill") }
                        .accessibilityLabel(phrase("Clear", "پاک کردن"))
                }
            }
            .padding(12)
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.tileRadius))
            .overlay(RoundedRectangle(cornerRadius: prefs.tileRadius).strokeBorder(Paper.border, lineWidth: 0.7))
            .padding(.horizontal, 20)

            if matches.isEmpty {
                Text(query.isEmpty ? phrase("Create your first page below.", "با دکمهٔ پایین اولین صفحه را بساز.") : phrase("No matching pages", "صفحه‌ای پیدا نشد"))
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 20)
                    .padding(.vertical, 8)
                Spacer(minLength: 0)
            } else {
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(Array(matches.enumerated()), id: \.element.id) { index, page in
                            HStack(spacing: 4) {
                                recentRow(page)
                                Button {
                                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                    actionPage = page
                                } label: {
                                    Image(systemName: "ellipsis")
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(.secondary)
                                        .frame(width: 34, height: 34)
                                        .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                .padding(.trailing, 8)
                            }
                            .simultaneousGesture(
                                LongPressGesture(minimumDuration: 0.4)
                                    .onEnded { _ in
                                        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                                        actionPage = page
                                    }
                            )
                            if index < matches.count - 1 {
                                Divider().padding(.leading, 60)
                            }
                        }
                    }
                    .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                    .clipShape(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                    .padding(.horizontal, 20)
                    .padding(.bottom, 24)
                }
                .scrollDismissesKeyboard(.interactively)
            }
        }
    }

    private func pageActionItems(_ page: PageSummary) -> [DSActionItem] {
        var items: [DSActionItem] = [
            DSActionItem(
                title: library.isPageLocked(page.id) ? phrase("Remove lock", "حذف قفل") : phrase("Lock with Face ID", "قفل با Face ID"),
                subtitle: phrase("Protect this page on device", "محافظت از صفحه روی دستگاه"),
                icon: library.isPageLocked(page.id) ? "lock.open" : "lock",
                destructive: false
            ) {
                togglePageLock(page.id)
            }
        ]
        if library.space != nil {
            items.append(
                DSActionItem(
                    title: phrase("Share public link", "اشتراک‌گذاری لینک عمومی"),
                    subtitle: phrase("Publish & copy read-only link", "انتشار و کپی لینک عمومی"),
                    icon: "square.and.arrow.up",
                    destructive: false
                ) {
                    sharePagePublicly(page.id)
                }
            )
        }
        if library.writable {
            items.append(
                DSActionItem(
                    title: phrase("Delete", "حذف"),
                    subtitle: phrase("Move page to trash", "انتقال صفحه به سطل زباله"),
                    icon: "trash",
                    destructive: true
                ) {
                    confirmTrashPage = page
                }
            )
        }
        return items
    }

    private func togglePageLock(_ id: String) {
        if library.isPageLocked(id) {
            Task {
                if await library.unlockPageWithFaceID(id) {
                    library.setPageLocked(id, false)
                }
            }
        } else {
            library.setPageLocked(id, true)
        }
    }

    private func sharePagePublicly(_ id: String) {
        guard let space = library.space else { return }
        Task {
            do {
                let urlStr = try await ServerClient.shared.sharePage(ws: space.id, page: id)
                UIPasteboard.general.string = urlStr
                if let url = URL(string: urlStr),
                   let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
                   let root = scene.windows.first?.rootViewController {
                    let vc = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                    root.present(vc, animated: true)
                }
            } catch {
                library.problem = error.localizedDescription
            }
        }
    }

    private func dockTitle(for index: Int) -> String {
        switch index {
        case 0: return phrase("Home", "خانه")
        case 1: return phrase("Pages", "صفحه‌ها")
        case 2: return phrase("Files", "فایل‌ها")
        default: return phrase("New page", "صفحهٔ جدید")
        }
    }

    private func dockScale(for index: Int, active: Bool) -> (scale: CGFloat, lift: CGFloat) {
        if let x = dockDragX, let mid = dockFrames[index]?.midX {
            let d = abs(x - mid)
            let norm = max(0, 1 - d / 88.0)
            let curve = norm * norm
            return (1.0 + 0.34 * curve, -10.0 * curve)
        }
        return (active ? 1.03 : 1.0, 0)
    }

    private var navigation: some View {
        let dockRadius = max(20, prefs.cardRadius + 6)
        return HStack {
            Spacer(minLength: 0)
            ZStack(alignment: .top) {
                HStack(spacing: 6) {
                    dockTabItem(0, "house", activeSymbol: "house.fill", label: phrase("Home", "خانه"))
                    dockTabItem(1, "doc.text", activeSymbol: "doc.text.fill", label: phrase("Pages", "صفحه‌ها"))
                    dockTabItem(2, "folder", activeSymbol: "folder.fill", label: phrase("Files", "فایل‌ها"))

                    Rectangle()
                        .fill(Paper.border)
                        .frame(width: 1, height: 28)
                        .padding(.horizontal, 2)

                    let plusState = dockScale(for: 3, active: false)
                    Button {
                        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                        showNewSheet = true
                    } label: {
                        VStack(spacing: 3) {
                            Image(systemName: "plus")
                                .font(.system(size: 16, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(width: 34, height: 34)
                                .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: max(10, prefs.smallRadius), style: .continuous))
                                .shadow(color: prefs.accentColor.opacity(0.25), radius: 5, y: 2)
                                .scaleEffect(plusState.scale)
                                .offset(y: plusState.lift)
                            Text(phrase("New", "جدید"))
                                .font(.system(size: 9.5, weight: .medium))
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                        }
                        .frame(width: 48, height: 52)
                        .background(
                            GeometryReader { geo in
                                Color.clear.preference(key: DockFrameKey.self, value: [3: geo.frame(in: .named("mac-dock"))])
                            }
                        )
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(phrase("New page", "صفحهٔ جدید"))
                    .accessibilityIdentifier("create")
                    .disabled(!library.writable)
                    .opacity(library.writable ? 1 : 0.45)
                    .sheet(isPresented: $showNewSheet) {
                        NewActionSheet(
                            onNewPage: {
                                showNewSheet = false
                                open(nil)
                            },
                            onDailyNote: {
                                showNewSheet = false
                                Task {
                                    do {
                                        let id = try await library.openTodayNote(persian: Persian.active)
                                        presentDocument(id: id, editing: true)
                                    } catch {
                                        library.problem = error.localizedDescription
                                    }
                                }
                            },
                            onVoiceNote: {
                                showNewSheet = false
                                tab = 0
                                showQuickVoice = true
                            }
                        )
                        .tint(prefs.accentColor)
                        .preferredColorScheme(prefs.colorScheme)
                        .presentationDetents([.height(250)])
                        .presentationDragIndicator(.visible)
                    }
                    .sheet(item: $actionPage) { page in
                        DSActionMenuSheet(
                            title: page.name,
                            subtitle: page.preview.isEmpty ? nil : page.preview,
                            items: pageActionItems(page)
                        )
                        .tint(prefs.accentColor)
                        .preferredColorScheme(prefs.colorScheme)
                    }
                    .sheet(item: $confirmTrashPage) { page in
                        DSConfirmSheet(
                            title: phrase("Move to trash?", "انتقال به سطل زباله؟"),
                            message: phrase("“\(page.name)” will be moved to Trash and can be restored later.", "«\(page.name)» به سطل زباله منتقل می‌شود و بعداً قابل بازیابی است."),
                            confirmLabel: phrase("Delete", "حذف"),
                            destructive: true
                        ) {
                            UINotificationFeedbackGenerator().notificationOccurred(.warning)
                            Task {
                                do { try await library.trashItem(id: page.id) }
                                catch { library.problem = error.localizedDescription }
                            }
                        }
                        .tint(prefs.accentColor)
                        .preferredColorScheme(prefs.colorScheme)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background {
                    RoundedRectangle(cornerRadius: dockRadius, style: .continuous)
                        .fill(.ultraThinMaterial)
                        .overlay(RoundedRectangle(cornerRadius: dockRadius, style: .continuous).fill(Paper.card.opacity(0.48)))
                }
                .overlay(
                    RoundedRectangle(cornerRadius: dockRadius, style: .continuous)
                        .strokeBorder(
                            LinearGradient(colors: [.white.opacity(0.55), Paper.border], startPoint: .top, endPoint: .bottom),
                            lineWidth: 0.8
                        )
                )
                .shadow(color: .black.opacity(0.12), radius: 20, y: 8)
                .overlay(alignment: .topLeading) {
                    if let hovered = dockHovered, let frame = dockFrames[hovered] {
                        Text(dockTitle(for: hovered))
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.primary)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                            .shadow(color: .black.opacity(0.10), radius: 8, y: 3)
                            .fixedSize()
                            .position(x: frame.midX, y: -22)
                            .allowsHitTesting(false)
                            .transition(prefs.reduceMotion ? .opacity : .opacity.combined(with: .scale(scale: 0.9)))
                    }
                }
                .coordinateSpace(name: "mac-dock")
                .onPreferenceChange(DockFrameKey.self) { dockFrames.merge($0) { _, new in new } }
                .simultaneousGesture(
                    DragGesture(minimumDistance: 2, coordinateSpace: .named("mac-dock"))
                        .onChanged { value in
                            dockDragX = value.location.x
                            let validKeys = library.writable ? [0, 1, 2, 3] : [0, 1, 2]
                            let nearest = validKeys.min { a, b in
                                abs((dockFrames[a]?.midX ?? .greatestFiniteMagnitude) - value.location.x) <
                                abs((dockFrames[b]?.midX ?? .greatestFiniteMagnitude) - value.location.x)
                            }
                            if let nearest, nearest != dockHovered {
                                UISelectionFeedbackGenerator().selectionChanged()
                                if prefs.reduceMotion {
                                    dockHovered = nearest
                                    if nearest < 3, tab != nearest { tab = nearest }
                                } else {
                                    withAnimation(.spring(response: 0.18, dampingFraction: 0.72)) {
                                        dockHovered = nearest
                                        if nearest < 3, tab != nearest { tab = nearest }
                                    }
                                }
                            }
                        }
                        .onEnded { _ in
                            let released = dockHovered
                            if prefs.reduceMotion {
                                dockDragX = nil
                                dockHovered = nil
                            } else {
                                withAnimation(.spring(response: 0.24, dampingFraction: 0.72)) {
                                    dockDragX = nil
                                    dockHovered = nil
                                }
                            }
                            if released == 3, library.writable {
                                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                                open(nil)
                            }
                        }
                )
            }
            Spacer(minLength: 0)
        }
        .padding(.bottom, 6)
    }

    private func dockTabItem(_ value: Int, _ symbol: String, activeSymbol: String, label: String) -> some View {
        let active = tab == value
        let state = dockScale(for: value, active: active)
        return Button {
            guard tab != value else { return }
            UISelectionFeedbackGenerator().selectionChanged()
            if prefs.reduceMotion {
                tab = value
            } else {
                withAnimation(.spring(response: 0.22, dampingFraction: 0.66)) { tab = value }
            }
        } label: {
            VStack(spacing: 3) {
                ZStack(alignment: .bottom) {
                    Image(systemName: active ? activeSymbol : symbol)
                        .font(.system(size: 17, weight: active ? .semibold : .regular))
                        .foregroundStyle(active ? prefs.accentColor : .secondary)
                        .frame(width: 38, height: 34)
                        .background(
                            RoundedRectangle(cornerRadius: max(10, prefs.smallRadius), style: .continuous)
                                .fill(active ? prefs.accentColor.opacity(0.14) : Color.primary.opacity(0.05))
                        )
                        .scaleEffect(state.scale)
                        .offset(y: state.lift)
                }

                HStack(spacing: 3) {
                    if active {
                        Circle()
                            .fill(prefs.accentColor)
                            .frame(width: 4, height: 4)
                    }
                    Text(label)
                        .font(.system(size: 9.5, weight: active ? .bold : .medium))
                        .foregroundStyle(active ? prefs.accentColor : .secondary)
                        .lineLimit(1)
                }
            }
            .frame(width: 56, height: 52)
            .background(
                GeometryReader { geo in
                    Color.clear.preference(key: DockFrameKey.self, value: [value: geo.frame(in: .named("mac-dock"))])
                }
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityAddTraits(active ? .isSelected : [])
        .accessibilityIdentifier("tab-\(value)")
    }

    private func presentDocument(id: String, editing: Bool) {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        let route = PageRoute(id: id, editing: editing)
        if prefs.reduceMotion {
            document = route
        } else {
            withAnimation(.spring(response: 0.30, dampingFraction: 0.90)) {
                document = route
            }
        }
    }

    private func open(_ page: PageSummary?) {
        guard !opening, page != nil || library.writable else { return }
        opening = true
        Task {
            defer { opening = false }
            do {
                if let page {
                    presentDocument(id: page.id, editing: library.writable)
                } else {
                    presentDocument(id: try await library.create(), editing: true)
                }
            } catch { library.problem = error.localizedDescription }
        }
    }

    private func handleDeepLink(_ url: URL) {
        document = nil
        settings = false
        account = false
        showTasks = false
        flashcards = false
        showGraph = false
        widgetCardSheet = nil
        opening = false

        switch url.host {
        case "new-note":
            open(nil)
        case "tasks":
            showTasks = true
        case "flashcards":
            let requestedId = URLComponents(url: url, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "cardId" })?.value
            let due = library.flashcards.filter(\.due)
            var queue = due.isEmpty ? library.flashcards : due
            if let requestedId, let target = library.flashcards.first(where: { $0.id == requestedId }) {
                queue.removeAll { $0.id == target.id }
                queue.insert(target, at: 0)
            }
            if let first = queue.first {
                widgetCardSheet = WidgetCardSheet(title: first.deckTitle, cards: queue)
            } else {
                flashcards = true
            }
        case "open":
            if let comps = URLComponents(url: url, resolvingAgainstBaseURL: false),
               let id = comps.queryItems?.first(where: { $0.name == "id" })?.value,
               !id.isEmpty {
                presentDocument(id: id, editing: library.writable)
            }
        default:
            break
        }
    }

    private func reload() async {
        guard !opening else { return }
        opening = true
        defer { opening = false }
        do { try await library.sync() } catch { library.problem = error.localizedDescription }
    }
}

enum SwipeAxis {
    case undecided, horizontal, vertical
}

final class SwipeCoordinator {
    static let shared = SwipeCoordinator()
    var rowActive = false
    var tabActive = false
    var suppressTabUntil: Date = .distantPast
    var isTabBlocked: Bool { rowActive || Date() < suppressTabUntil }
    func beginRow() {
        rowActive = true
        suppressTabUntil = Date().addingTimeInterval(0.45)
    }
    func endRow() {
        rowActive = false
        suppressTabUntil = Date().addingTimeInterval(0.35)
    }
}

struct SwipeDeleteRow<Content: View>: View {
    @EnvironmentObject private var prefs: AppPreferences
    let enabled: Bool
    let onDelete: () -> Void
    var onSwipingChange: ((Bool) -> Void)? = nil
    @ViewBuilder let content: () -> Content
    @State private var offsetX: CGFloat = 0
    @State private var snappedSide: CGFloat = 0 // -1 = left revealed, 1 = right revealed, 0 = closed
    @State private var dragAxis: SwipeAxis = .undecided

    var body: some View {
        ZStack {
            if enabled && abs(offsetX) > 0.5 {
                HStack {
                    deletePill
                    Spacer()
                    deletePill
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color(red: 0.83, green: 0.29, blue: 0.23))
            }

            content()
                .background(Paper.card)
                .offset(x: offsetX)
                .highPriorityGesture(
                    DragGesture(minimumDistance: 8)
                        .onChanged { value in
                            guard enabled else { return }
                            let coord = SwipeCoordinator.shared
                            if coord.tabActive {
                                dragAxis = .vertical
                                return
                            }
                            let dx = value.translation.width
                            let dy = value.translation.height
                            if dragAxis == .undecided {
                                guard max(abs(dx), abs(dy)) > 6 else { return }
                                if abs(dx) > abs(dy) * 1.25 {
                                    dragAxis = .horizontal
                                    coord.beginRow()
                                    onSwipingChange?(true)
                                } else {
                                    dragAxis = .vertical
                                    return
                                }
                            }
                            guard dragAxis == .horizontal else { return }
                            coord.beginRow()
                            offsetX = snappedSide * 88 + dx
                        }
                        .onEnded { value in
                            let wasHorizontal = dragAxis == .horizontal
                            dragAxis = .undecided
                            if wasHorizontal {
                                SwipeCoordinator.shared.endRow()
                                onSwipingChange?(false)
                            }
                            guard enabled, wasHorizontal else { return }
                            let dist = abs(offsetX)
                            let dir: CGFloat = offsetX >= 0 ? 1 : -1
                            withAnimation(prefs.reduceMotion ? nil : .spring(response: 0.26, dampingFraction: 0.82)) {
                                if dist > 130 {
                                    UINotificationFeedbackGenerator().notificationOccurred(.warning)
                                    offsetX = dir * 420
                                    onDelete()
                                } else if dist > 48 {
                                    offsetX = dir * 88
                                    snappedSide = dir
                                } else {
                                    offsetX = 0
                                    snappedSide = 0
                                }
                            }
                        }
                )
        }
        .clipped()
    }

    private var deletePill: some View {
        Button {
            UINotificationFeedbackGenerator().notificationOccurred(.warning)
            let dir: CGFloat = offsetX >= 0 ? 1 : -1
            withAnimation(prefs.reduceMotion ? nil : .spring(response: 0.25, dampingFraction: 0.85)) {
                offsetX = dir * 420
            }
            onDelete()
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "trash.fill")
                    .font(.subheadline.weight(.semibold))
                Text(phrase("Delete", "حذف"))
                    .font(.subheadline.weight(.semibold))
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 16)
            .frame(maxHeight: .infinity)
        }
        .buttonStyle(.plain)
    }
}

private struct WidgetCardSheet: Identifiable {
    let id = UUID()
    let title: String
    let cards: [FlashcardItem]
}

private struct TrashScreen: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    @State private var query = ""
    @State private var confirmPurge: TrashedItem? = nil
    @State private var confirmPurgeAll = false

    private var filtered: [TrashedItem] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return library.trashedItems }
        return library.trashedItems.filter { $0.name.localizedStandardContains(q) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                HStack(spacing: 8) {
                    Image(systemName: "trash")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(prefs.accentColor)
                        .frame(width: 30, height: 30)
                        .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                    Text(phrase("Trash", "سطل زباله"))
                        .font(.headline.weight(.bold))
                }

                Spacer()

                if library.writable && !library.trashedItems.isEmpty {
                    Button {
                        confirmPurgeAll = true
                    } label: {
                        HStack(spacing: 5) {
                            Image(systemName: "trash.slash")
                                .font(.caption.weight(.semibold))
                            Text(phrase("Delete all", "حذف همه"))
                                .font(.caption.weight(.semibold))
                        }
                        .foregroundStyle(prefs.accentColor)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 7)
                        .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous)
                                .strokeBorder(prefs.accentColor.opacity(0.28), lineWidth: 0.7)
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 18)
            .padding(.top, 18)

            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField(phrase("Search trash…", "جست‌وجو در سطل زباله…"), text: $query)
                    .contentDirection(query)
                if !query.isEmpty {
                    Button { query = "" } label: { Image(systemName: "xmark.circle.fill") }
                }
            }
            .padding(11)
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
            .padding(.horizontal, 18)

            if filtered.isEmpty {
                VStack(spacing: 12) {
                    Image(systemName: "trash")
                        .font(.system(size: 34))
                        .foregroundStyle(prefs.accentColor.opacity(0.45))
                    Text(query.isEmpty ? phrase("Trash is empty.", "سطل زباله خالی است.") : phrase("No matching pages in trash.", "صفحه‌ای در سطل زباله پیدا نشد."))
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(Array(filtered.enumerated()), id: \.element.id) { index, item in
                            HStack(spacing: 12) {
                                PageIconView(icon: prefs.showIcons ? item.icon : nil, fallback: "doc.text", boxSize: 34, cornerRadius: prefs.smallRadius)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(item.name)
                                        .font(.subheadline.weight(.semibold))
                                        .lineLimit(1)
                                        .contentDirection(item.name)
                                    if item.trashedAt > 0 {
                                        Text(Date(timeIntervalSince1970: item.trashedAt / 1000), style: .relative)
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                    }
                                }
                                Spacer(minLength: 8)
                                if library.writable {
                                    Button {
                                        UINotificationFeedbackGenerator().notificationOccurred(.success)
                                        Task {
                                            do { try await library.restoreItem(id: item.id) }
                                            catch { library.problem = error.localizedDescription }
                                        }
                                    } label: {
                                        Image(systemName: "arrow.uturn.backward")
                                            .font(.subheadline.weight(.semibold))
                                            .foregroundStyle(prefs.accentColor)
                                            .frame(width: 34, height: 34)
                                            .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityLabel(phrase("Restore", "بازگردانی"))

                                    Button {
                                        confirmPurge = item
                                    } label: {
                                        Image(systemName: "trash.slash")
                                            .font(.subheadline.weight(.semibold))
                                            .foregroundStyle(.red)
                                            .frame(width: 34, height: 34)
                                            .background(Color.red.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityLabel(phrase("Delete permanently", "حذف همیشگی"))
                                }
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                            if index < filtered.count - 1 {
                                Divider().padding(.leading, 56)
                            }
                        }
                    }
                    .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                    .padding(.horizontal, 18)
                    .padding(.bottom, 24)
                }
            }
        }
        .background(Paper.backdrop.ignoresSafeArea())
        .task { await library.loadTrashed() }
        .sheet(isPresented: $confirmPurgeAll) {
            DSConfirmSheet(
                title: phrase("Empty trash?", "خالی‌کردن سطل زباله؟"),
                message: phrase("All \(library.trashedItems.count) items in Trash will be permanently deleted.", "همهٔ \(library.trashedItems.count) مورد داخل سطل زباله برای همیشه پاک می‌شوند."),
                confirmLabel: phrase("Delete all", "حذف همه"),
                destructive: true
            ) {
                UINotificationFeedbackGenerator().notificationOccurred(.warning)
                Task {
                    do { try await library.purgeAllTrashed() }
                    catch { library.problem = error.localizedDescription }
                }
            }
            .tint(prefs.accentColor)
            .preferredColorScheme(prefs.colorScheme)
        }
        .sheet(item: $confirmPurge) { target in
            DSConfirmSheet(
                title: phrase("Delete permanently?", "حذف همیشگی؟"),
                message: phrase("“\(target.name)” will be permanently erased from this workspace.", "«\(target.name)» برای همیشه از فضای کاری پاک می‌شود."),
                confirmLabel: phrase("Delete forever", "حذف همیشگی"),
                destructive: true
            ) {
                UINotificationFeedbackGenerator().notificationOccurred(.warning)
                Task {
                    do { try await library.purgeItem(id: target.id) }
                    catch { library.problem = error.localizedDescription }
                }
            }
            .tint(prefs.accentColor)
            .preferredColorScheme(prefs.colorScheme)
        }
    }
}

private struct DockFrameKey: PreferenceKey {
    static var defaultValue: [Int: CGRect] = [:]
    static func reduce(value: inout [Int: CGRect], nextValue: () -> [Int: CGRect]) {
        value.merge(nextValue()) { _, new in new }
    }
}

private struct NewActionSheet: View {
    @EnvironmentObject private var prefs: AppPreferences
    let onNewPage: () -> Void
    let onDailyNote: () -> Void
    let onVoiceNote: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            VStack(spacing: 0) {
                row(phrase("New page", "صفحهٔ جدید"), subtitle: phrase("Blank document", "سند خالی"), icon: "doc.text", action: onNewPage)
                Divider().padding(.leading, 56)
                row(phrase("Today's note", "یادداشت امروز"), subtitle: phrase("Daily journal & plan", "برنامه و یادداشت روزانه"), icon: "calendar", action: onDailyNote)
                Divider().padding(.leading, 56)
                row(phrase("Voice note", "یادداشت صوتی"), subtitle: phrase("Record audio & transcribe via MCP", "ضبط صدا و تبدیل متن با MCP"), icon: "mic.fill", action: onVoiceNote)
            }
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .padding(.top, 20)
        .padding(.bottom, 12)
        .background(Paper.backdrop.ignoresSafeArea())
    }

    private func row(_ title: String, subtitle: String, icon: String, action: @escaping () -> Void) -> some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            action()
        } label: {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(prefs.accentColor)
                    .frame(width: 34, height: 34)
                    .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.primary)
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Image(systemName: Persian.active ? "chevron.left" : "chevron.right")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(.tertiary)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 11)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

private struct WorkspaceMenuSheet: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    let onSync: (() -> Void)?
    let onAccount: () -> Void
    let onGraph: () -> Void
    let onTrash: () -> Void
    let onSettings: () -> Void

    var body: some View {
        VStack(spacing: 16) {
            HStack(spacing: 12) {
                ZStack {
                    RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous)
                        .fill(prefs.accentColor.opacity(0.12))
                        .frame(width: 40, height: 40)
                    Image("Quill")
                        .renderingMode(.template)
                        .resizable()
                        .scaledToFit()
                        .foregroundStyle(prefs.accentColor)
                        .frame(width: 21, height: 21)
                }

                VStack(alignment: .leading, spacing: 2) {
                    Text(library.space?.name ?? phrase("On my iPhone", "روی آیفون من"))
                        .font(.headline)
                        .lineLimit(1)
                    Text(library.space != nil ? phrase("Synced workspace", "فضای کاری همگام") : phrase("Local notebook", "دفترچه محلی"))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }

                Spacer()

                Button { dismiss() } label: {
                    Image(systemName: "xmark")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(.secondary)
                        .frame(width: 30, height: 30)
                        .background(Paper.card, in: Circle())
                        .overlay(Circle().strokeBorder(Paper.border, lineWidth: 0.7))
                }
                .buttonStyle(.plain)
            }

            VStack(spacing: 0) {
                if let onSync {
                    menuRow(phrase("Sync pages", "همگام‌سازی صفحه‌ها"), icon: "arrow.triangle.2.circlepath") {
                        dismiss()
                        onSync()
                    }
                    Divider().padding(.leading, 58)
                }
                menuRow(phrase("Account and workspaces", "حساب و فضاهای کاری"), icon: "square.stack.3d.up") {
                    dismiss()
                    onAccount()
                }
                Divider().padding(.leading, 58)
                menuRow(phrase("Knowledge graph", "گراف دانش"), icon: "point.3.connected.trianglepath.dotted") {
                    dismiss()
                    onGraph()
                }
                Divider().padding(.leading, 58)
                menuRow(phrase("Trash", "سطل زباله"), icon: "trash") {
                    dismiss()
                    onTrash()
                }
                Divider().padding(.leading, 58)
                menuRow(phrase("Settings", "تنظیمات"), icon: "gearshape") {
                    dismiss()
                    onSettings()
                }
            }
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .padding(.top, 20)
        .padding(.bottom, 12)
        .background(Paper.backdrop.ignoresSafeArea())
    }

    private func menuRow(_ title: String, icon: String, action: @escaping () -> Void) -> some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            action()
        } label: {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(prefs.accentColor)
                    .frame(width: 32, height: 32)
                    .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))

                Text(title)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.primary)

                Spacer()

                Image(systemName: Persian.active ? "chevron.left" : "chevron.right")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(.tertiary)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

private struct QuillFeatherShape: Shape {
    func path(in rect: CGRect) -> Path {
        let sx = rect.width / 24
        let sy = rect.height / 24
        let pt: (CGFloat, CGFloat) -> CGPoint = { x, y in
            CGPoint(x: rect.minX + x * sx, y: rect.minY + y * sy)
        }
        let s = min(sx, sy)
        var p = Path()
        p.move(to: pt(12.67, 19))
        p.addArc(center: pt(12.67, 17), radius: 2 * s, startAngle: .degrees(90), endAngle: .degrees(45), clockwise: true)
        p.addLine(to: pt(20.24, 12.24))
        p.addArc(center: pt(16, 8), radius: 6 * s, startAngle: .degrees(45), endAngle: .degrees(-135), clockwise: true)
        p.addLine(to: pt(5.586, 9.914))
        p.addArc(center: pt(7, 11.328), radius: 2 * s, startAngle: .degrees(225), endAngle: .degrees(180), clockwise: true)
        p.addLine(to: pt(5, 18))
        p.addArc(center: pt(6, 18), radius: 1 * s, startAngle: .degrees(180), endAngle: .degrees(90), clockwise: true)
        p.closeSubpath()
        return p
    }
}

private struct QuillShaftShape: Shape {
    func path(in rect: CGRect) -> Path {
        let sx = rect.width / 24
        let sy = rect.height / 24
        let pt: (CGFloat, CGFloat) -> CGPoint = { x, y in
            CGPoint(x: rect.minX + x * sx, y: rect.minY + y * sy)
        }
        var p = Path()
        p.move(to: pt(16, 8))
        p.addLine(to: pt(2, 22))
        p.move(to: pt(17.5, 15))
        p.addLine(to: pt(9, 15))
        return p
    }
}

struct DSActionItem: Identifiable {
    let id = UUID()
    let title: String
    let subtitle: String?
    let icon: String
    let destructive: Bool
    let action: () -> Void
}

struct DSActionMenuSheet: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    let title: String
    let subtitle: String?
    let items: [DSActionItem]

    private var sheetHeight: CGFloat {
        CGFloat(96 + items.count * 62)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title.isEmpty ? phrase("Untitled", "بدون عنوان") : title)
                    .font(.headline)
                    .foregroundStyle(.primary)
                    .lineLimit(1)
                if let sub = subtitle, !sub.isEmpty {
                    Text(sub)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }

            VStack(spacing: 0) {
                ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                    let tint = item.destructive ? Color(red: 0.83, green: 0.29, blue: 0.23) : prefs.accentColor
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        dismiss()
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
                            item.action()
                        }
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: item.icon)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(tint)
                                .frame(width: 34, height: 34)
                                .background(tint.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.title)
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(item.destructive ? tint : .primary)
                                if let sub = item.subtitle, !sub.isEmpty {
                                    Text(sub)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                        .lineLimit(1)
                                }
                            }
                            Spacer()
                            Image(systemName: Persian.active ? "chevron.left" : "chevron.right")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(.tertiary)
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 11)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)

                    if index < items.count - 1 {
                        Divider().padding(.leading, 56)
                    }
                }
            }
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .padding(.top, 20)
        .padding(.bottom, 12)
        .background(Paper.backdrop.ignoresSafeArea())
        .presentationDetents([.height(min(520, sheetHeight))])
        .presentationDragIndicator(.visible)
    }
}

struct DSConfirmSheet: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    let title: String
    let message: String
    let confirmLabel: String
    let destructive: Bool
    let onConfirm: () -> Void

    var body: some View {
        let tint = destructive ? Color(red: 0.83, green: 0.29, blue: 0.23) : prefs.accentColor
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                Image(systemName: destructive ? "trash.fill" : "checkmark.circle.fill")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(tint)
                    .frame(width: 38, height: 38)
                    .background(tint.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                VStack(alignment: .leading, spacing: 3) {
                    Text(title)
                        .font(.headline)
                        .foregroundStyle(.primary)
                    Text(message)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

            HStack(spacing: 10) {
                Button {
                    dismiss()
                } label: {
                    Text(phrase("Cancel", "انصراف"))
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.primary)
                        .frame(maxWidth: .infinity)
                        .frame(height: 42)
                        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                }
                .buttonStyle(.plain)

                Button {
                    dismiss()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
                        onConfirm()
                    }
                } label: {
                    Text(confirmLabel)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .frame(height: 42)
                        .background(tint, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                }
                .buttonStyle(.plain)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .padding(.top, 20)
        .padding(.bottom, 12)
        .background(Paper.backdrop.ignoresSafeArea())
        .presentationDetents([.height(215)])
        .presentationDragIndicator(.visible)
    }
}

struct DSTextPromptSheet: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    let title: String
    let placeholder: String
    let confirmLabel: String
    @State var text: String
    let onSubmit: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(title)
                .font(.headline)
                .foregroundStyle(.primary)

            TextField(placeholder, text: $text)
                .contentDirection(text)
                .padding(12)
                .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

            HStack(spacing: 10) {
                Button {
                    dismiss()
                } label: {
                    Text(phrase("Cancel", "انصراف"))
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.primary)
                        .frame(maxWidth: .infinity)
                        .frame(height: 42)
                        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                }
                .buttonStyle(.plain)

                Button {
                    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !trimmed.isEmpty else { return }
                    dismiss()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
                        onSubmit(trimmed)
                    }
                } label: {
                    Text(confirmLabel)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .frame(height: 42)
                        .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                }
                .buttonStyle(.plain)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .padding(.top, 20)
        .padding(.bottom, 12)
        .background(Paper.backdrop.ignoresSafeArea())
        .presentationDetents([.height(210)])
        .presentationDragIndicator(.visible)
    }
}
