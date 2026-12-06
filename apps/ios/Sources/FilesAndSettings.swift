import SwiftUI

struct TreeNode: Codable, Identifiable {
    let id, parent, title, kind, type, preview: String
    let icon: String?
    let isFolder: Bool?
    let children: Int
    let modified: Double
    var folder: Bool { isFolder == true }
    var name: String {
        if !title.isEmpty { return title }
        return folder ? phrase("New folder", "پوشهٔ جدید") : phrase("Untitled", "بدون عنوان")
    }
    var isDoc: Bool { type == "page" && kind == "doc" && !folder }
    var emoji: String? {
        guard let icon, !icon.isEmpty, !icon.hasPrefix("i:") else { return nil }
        return icon
    }
}

@MainActor
final class AppPreferences: ObservableObject {
    @AppStorage("nevis.theme") var theme = "system" { didSet { objectWillChange.send() } }
    @AppStorage("nevis.accent") var accent = "" { didSet { objectWillChange.send() } }
    @AppStorage("nevis.preset") var appearancePreset = "calm" { didSet { objectWillChange.send() } }
    @AppStorage("nevis.radius") var radius: Double = 10 { didSet { objectWillChange.send() } }
    @AppStorage("nevis.font") var font = "vazir" { didSet { objectWillChange.send() } }
    @AppStorage("nevis.fontEn") var fontEn = "" { didSet { objectWillChange.send() } }
    @AppStorage("nevis.fontSize") var fontSize: Double = 16 { didSet { objectWillChange.send() } }
    @AppStorage("nevis.reduceMotion") var reduceMotion = false { didSet { objectWillChange.send() } }
    @AppStorage("nevis.showIcons") var showIcons = true { didSet { objectWillChange.send() } }
    @AppStorage("nevis.showCovers") var showCovers = true { didSet { objectWillChange.send() } }
    @AppStorage("nevis.cardReminders") var cardReminders = true { didSet { objectWillChange.send() } }

    var colorScheme: ColorScheme? {
        switch theme {
        case "light": return .light
        case "dark": return .dark
        default: return nil
        }
    }

    var accentColor: Color { Paper.accent(hex: accent.isEmpty ? nil : accent) }
    var washColor: Color { Paper.tintWash(hex: accent.isEmpty ? nil : accent) }
    var cardRadius: CGFloat { CGFloat(radius) * 1.5 }
    var tileRadius: CGFloat { CGFloat(radius) }
    var smallRadius: CGFloat { max(4, CGFloat(radius) * 0.7) }

    var customFontName: String? {
        if Persian.active {
            switch font {
            case "vazir": return "Vazirmatn-Regular"
            case "estedad": return "Estedad-Regular"
            case "notosans": return "NotoSansArabic-Regular"
            case "ibm": return "IBMPlexSansArabic-Regular"
            case "kufi": return "NotoKufiArabic-Regular"
            case "naskh": return "NotoNaskhArabic-Regular"
            case "amiri": return "Amiri-Regular"
            default: return nil
            }
        } else {
            switch fontEn {
            case "": return "InstrumentSans-Regular"
            case "inter": return "Inter-Regular"
            case "jakarta": return "PlusJakartaSans-Regular"
            case "sourceserif": return "SourceSerif4-Regular"
            case "jetbrains": return "JetBrainsMono-Regular"
            default: return nil
            }
        }
    }

    var appFont: Font { appFont(size: 16) }

    func appFont(size: CGFloat) -> Font {
        if let name = customFontName { return .custom(name, size: size) }
        return .system(size: size)
    }

    func syncAppIcon() {
        guard UIApplication.shared.supportsAlternateIcons else { return }
        let target: String?
        if accent.isEmpty {
            target = nil
        } else {
            let candidates: [(name: String?, r: CGFloat, g: CGFloat, b: CGFloat)] = [
                (nil, 0x08/255.0, 0x7f/255.0, 0x74/255.0),
                ("AppIcon-Violet", 0x68/255.0, 0x57/255.0, 0xf0/255.0),
                ("AppIcon-Blue",   0x3b/255.0, 0x6c/255.0, 0xf6/255.0),
                ("AppIcon-Green",  0x22/255.0, 0xb0/255.0, 0x7d/255.0),
                ("AppIcon-Coral",  0xef/255.0, 0x5b/255.0, 0x4f/255.0),
            ]
            if let ui = UIColor(hex: accent) {
                var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
                ui.getRed(&r, green: &g, blue: &b, alpha: &a)
                target = candidates.min(by: {
                    let d1 = pow($0.r - r, 2) + pow($0.g - g, 2) + pow($0.b - b, 2)
                    let d2 = pow($1.r - r, 2) + pow($1.g - g, 2) + pow($1.b - b, 2)
                    return d1 < d2
                })?.name
            } else {
                target = nil
            }
        }
        guard UIApplication.shared.alternateIconName != target else { return }
        UIApplication.shared.setAlternateIconName(target) { _ in }
    }

    var enginePayload: [String: Any] {
        [
            "theme": theme,
            "accent": accent.isEmpty ? NSNull() : accent,
            "appearancePreset": "calm",
            "radius": Int(radius),
            "font": font,
            "fontEn": fontEn.isEmpty ? NSNull() : fontEn,
            "fontSize": Int(fontSize),
            "reduceMotion": reduceMotion,
            "showIcons": showIcons,
            "showCovers": showCovers,
            "cardReminders": cardReminders,
            "lang": Persian.active ? "fa" : "en",
        ]
    }

    func reset() {
        theme = "system"
        accent = ""
        appearancePreset = "calm"
        radius = 10
        font = "vazir"
        fontEn = ""
        fontSize = 16
        reduceMotion = false
        showIcons = true
        showCovers = true
        cardReminders = true
    }
}

struct FilesScreen: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    @State private var stack: [TreeNode] = []
    @State private var showAll = false
    @State private var query = ""
    @State private var showNewFolder = false
    @State private var showAddMenu = false
    @State private var newFolderName = ""
    @State private var renameTarget: TreeNode?
    @State private var renameText = ""
    @State private var moveTarget: TreeNode?
    @State private var trashTarget: TreeNode?
    @State private var actionNode: TreeNode?
    @State private var dropTargetId: String?
    @State private var pendingDrop: PendingDrop?
    let onOpen: (String, Bool) -> Void

    private struct PendingDrop: Identifiable {
        let id = UUID()
        let source: TreeNode
        let destinationId: String
        let destinationName: String
    }

    private func canDrop(_ draggedId: String, into destId: String) -> Bool {
        guard library.writable, draggedId != destId else { return false }
        if destId.isEmpty { return true }
        var cur = destId
        var steps = 0
        while !cur.isEmpty && steps < 200 {
            if cur == draggedId { return false }
            cur = library.treeNodes.first(where: { $0.id == cur })?.parent ?? ""
            steps += 1
        }
        return true
    }

    private func handleDrop(_ ids: [String], into destId: String, name: String) -> Bool {
        guard let draggedId = ids.first,
              canDrop(draggedId, into: destId),
              let source = library.treeNodes.first(where: { $0.id == draggedId }) else { return false }
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        pendingDrop = PendingDrop(source: source, destinationId: destId, destinationName: name)
        return true
    }

    private var currentParent: String { stack.last?.id ?? "" }

    private var filteredNodes: [TreeNode] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let base: [TreeNode]
        if !q.isEmpty {
            base = library.treeNodes.filter { $0.name.localizedStandardContains(q) || $0.preview.localizedStandardContains(q) }
        } else if showAll {
            base = library.treeNodes
        } else {
            base = library.treeNodes.filter { $0.parent == currentParent }
        }
        return base.sorted { ($0.modified, $0.id) > ($1.modified, $1.id) }
    }

    private var folders: [TreeNode] { filteredNodes.filter(\.folder) }
    private var docs: [TreeNode] { filteredNodes.filter { !$0.folder } }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                header

                if !stack.isEmpty && !showAll && query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    breadcrumbBar
                }

                DesignSegmentedTabs(
                    selection: $showAll,
                    options: [
                        (false, phrase("Browse", "مرور پوشه‌ها")),
                        (true, phrase("All (\(library.treeNodes.count))", "همه (\(library.treeNodes.count))")),
                    ]
                )

                searchBar

                if filteredNodes.isEmpty {
                    emptyView
                } else if !showAll && query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    if !folders.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(phrase("Folders", "پوشه‌ها"))
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.secondary)
                                .padding(.horizontal, 4)

                            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                                ForEach(folders) { folder in
                                    folderTile(folder)
                                }
                            }
                        }
                    }

                    if !docs.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(phrase("Pages", "صفحه‌ها"))
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.secondary)
                                .padding(.horizontal, 4)
                            docGroup(docs)
                        }
                    }
                } else {
                    docGroup(filteredNodes)
                }
            }
            .padding(.horizontal, 18)
            .padding(.top, 10)
            .padding(.bottom, 28)
        }
        .scrollDismissesKeyboard(.interactively)
        .sheet(isPresented: $showAddMenu) {
            DSActionMenuSheet(
                title: phrase("Create", "ساختن"),
                subtitle: nil,
                items: [
                    DSActionItem(
                        title: phrase("New folder", "پوشهٔ جدید"),
                        subtitle: phrase("Organize pages into a folder", "مرتب‌سازی صفحه‌ها در پوشه"),
                        icon: "folder.badge.plus",
                        destructive: false
                    ) {
                        newFolderName = ""
                        showNewFolder = true
                    },
                    DSActionItem(
                        title: phrase("New page", "صفحهٔ جدید"),
                        subtitle: phrase("Start writing a new page", "شروع نوشتن یک صفحهٔ جدید"),
                        icon: "doc.badge.plus",
                        destructive: false
                    ) {
                        Task {
                            do {
                                let id = try await library.create(parent: showAll ? "" : currentParent)
                                onOpen(id, true)
                            } catch { library.problem = error.localizedDescription }
                        }
                    }
                ]
            )
            .tint(prefs.accentColor)
            .preferredColorScheme(prefs.colorScheme)
        }
        .sheet(isPresented: $showNewFolder) {
            DSTextPromptSheet(
                title: phrase("New folder", "پوشهٔ جدید"),
                placeholder: phrase("Folder name", "نام پوشه"),
                confirmLabel: phrase("Create", "ساختن"),
                text: ""
            ) { name in
                let targetParent = showAll ? "" : currentParent
                Task {
                    do { _ = try await library.createFolder(parent: targetParent, title: name) }
                    catch { library.problem = error.localizedDescription }
                }
            }
            .tint(prefs.accentColor)
            .preferredColorScheme(prefs.colorScheme)
        }
        .sheet(item: $renameTarget) { node in
            DSTextPromptSheet(
                title: phrase("Rename", "تغییر نام"),
                placeholder: phrase("Name", "نام جدید"),
                confirmLabel: phrase("Save", "ذخیره"),
                text: node.title
            ) { trimmed in
                Task {
                    do { try await library.renameItem(id: node.id, title: trimmed) }
                    catch { library.problem = error.localizedDescription }
                }
            }
            .tint(prefs.accentColor)
            .preferredColorScheme(prefs.colorScheme)
        }
        .sheet(item: $trashTarget) { node in
            DSConfirmSheet(
                title: phrase("Move to trash?", "انتقال به سطل زباله؟"),
                message: phrase("“\(node.name)” will be moved to Trash and can be restored later.", "«\(node.name)» به سطل زباله منتقل می‌شود و بعداً قابل بازیابی است."),
                confirmLabel: phrase("Delete", "حذف"),
                destructive: true
            ) {
                UINotificationFeedbackGenerator().notificationOccurred(.warning)
                Task {
                    do {
                        try await library.trashItem(id: node.id)
                        stack.removeAll { $0.id == node.id }
                    } catch { library.problem = error.localizedDescription }
                }
            }
            .tint(prefs.accentColor)
            .preferredColorScheme(prefs.colorScheme)
        }
        .sheet(item: $actionNode) { node in
            DSActionMenuSheet(
                title: node.name,
                subtitle: node.preview.isEmpty ? nil : node.preview,
                items: fileActionItems(node)
            )
            .tint(prefs.accentColor)
            .preferredColorScheme(prefs.colorScheme)
        }
        .sheet(item: $moveTarget) { target in
            MoveDestinationSheet(item: target, nodes: library.treeNodes) { destId, copyMode in
                moveTarget = nil
                Task {
                    do {
                        if copyMode { _ = try await library.copyItem(id: target.id, parent: destId) }
                        else { try await library.moveItem(id: target.id, parent: destId) }
                    } catch { library.problem = error.localizedDescription }
                }
            }
            .tint(prefs.accentColor)
            .preferredColorScheme(prefs.colorScheme)
        }
        .overlay {
            if let drop = pendingDrop {
                ZStack {
                    Color.black.opacity(0.32)
                        .ignoresSafeArea()
                        .onTapGesture { pendingDrop = nil }

                    VStack(spacing: 14) {
                        HStack(spacing: 10) {
                            PageIconView(icon: prefs.showIcons ? drop.source.icon : nil, fallback: drop.source.folder ? "folder.fill" : "doc.text", boxSize: 38, cornerRadius: prefs.smallRadius)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(drop.source.name)
                                    .font(.subheadline.weight(.bold))
                                    .lineLimit(1)
                                    .contentDirection(drop.source.name)
                                Text(phrase("To “\(drop.destinationName)”", "به پوشهٔ «\(drop.destinationName)»"))
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                            }
                            Spacer()
                        }

                        VStack(spacing: 8) {
                            if drop.source.parent != drop.destinationId {
                                Button {
                                    pendingDrop = nil
                                    Task {
                                        do { try await library.moveItem(id: drop.source.id, parent: drop.destinationId) }
                                        catch { library.problem = error.localizedDescription }
                                    }
                                } label: {
                                    Label(phrase("Move here", "انتقال به این پوشه"), systemImage: "arrow.right.doc.on.clipboard")
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(.white)
                                        .frame(maxWidth: .infinity)
                                        .padding(.vertical, 11)
                                        .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                                }
                                .buttonStyle(.plain)
                            }

                            Button {
                                pendingDrop = nil
                                Task {
                                    do { _ = try await library.copyItem(id: drop.source.id, parent: drop.destinationId) }
                                    catch { library.problem = error.localizedDescription }
                                }
                            } label: {
                                Label(phrase("Copy here", "کپی در این پوشه"), systemImage: "doc.on.doc")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(prefs.accentColor)
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 11)
                                    .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                            }
                            .buttonStyle(.plain)

                            Button {
                                pendingDrop = nil
                            } label: {
                                Text(phrase("Cancel", "انصراف"))
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(.secondary)
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 8)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(18)
                    .frame(maxWidth: 320)
                    .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.8))
                    .shadow(color: .black.opacity(0.18), radius: 22, y: 10)
                    .padding(.horizontal, 24)
                    .transition(prefs.reduceMotion ? .opacity : .scale(scale: 0.94).combined(with: .opacity))
                }
                .animation(prefs.reduceMotion ? nil : .spring(response: 0.24, dampingFraction: 0.82), value: pendingDrop?.id)
            }
        }
    }

    private var header: some View {
        HStack(spacing: 10) {
            if let parent = stack.last, !showAll {
                Button { stack.removeLast() } label: {
                    Image(systemName: "chevron.backward")
                        .font(.title3.weight(.semibold))
                }
                .frame(minWidth: 32, minHeight: 36)
                Text(parent.name)
                    .font(.title.bold())
                    .lineLimit(1)
                    .contentDirection(parent.name)
            } else {
                Text(phrase("Files", "فایل‌ها"))
                    .font(.largeTitle.bold())
            }
            Spacer()
            if library.writable {
                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    showAddMenu = true
                } label: {
                    Image(systemName: "plus.circle.fill")
                        .font(.title2)
                        .foregroundStyle(prefs.accentColor)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(phrase("Add file or folder", "افزودن پوشه یا صفحه"))
            }
        }
    }

    private var breadcrumbBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                let rootTargeted = dropTargetId == "__root__"
                Button {
                    stack.removeAll()
                } label: {
                    Label(phrase("Root", "همهٔ فایل‌ها"), systemImage: "folder")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(prefs.accentColor)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 5)
                        .background(prefs.accentColor.opacity(rootTargeted ? 0.24 : 0.10), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(rootTargeted ? prefs.accentColor : .clear, lineWidth: 1.2))
                }
                .buttonStyle(.plain)
                .dropDestination(for: String.self) { items, _ in
                    handleDrop(items, into: "", name: phrase("Root", "همهٔ فایل‌ها"))
                } isTargeted: { targeted in
                    dropTargetId = targeted ? "__root__" : (dropTargetId == "__root__" ? nil : dropTargetId)
                }

                ForEach(Array(stack.enumerated()), id: \.element.id) { idx, node in
                    let isTargeted = dropTargetId == node.id
                    Image(systemName: "chevron.forward")
                        .font(.caption2)
                        .foregroundStyle(.tertiary)
                    Button {
                        stack = Array(stack.prefix(idx + 1))
                    } label: {
                        Text(node.name)
                            .font(.caption.weight(idx == stack.count - 1 ? .bold : .medium))
                            .foregroundStyle(idx == stack.count - 1 ? .primary : .secondary)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 5)
                            .background(isTargeted ? prefs.accentColor.opacity(0.16) : Paper.card, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(isTargeted ? prefs.accentColor : Paper.border, lineWidth: isTargeted ? 1.2 : 0.6))
                    }
                    .buttonStyle(.plain)
                    .dropDestination(for: String.self) { items, _ in
                        handleDrop(items, into: node.id, name: node.name)
                    } isTargeted: { targeted in
                        dropTargetId = targeted ? node.id : (dropTargetId == node.id ? nil : dropTargetId)
                    }
                }
            }
        }
    }

    private var searchBar: some View {
        HStack {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
            TextField(phrase("Search files & folders", "جست‌وجوی پوشه‌ها و فایل‌ها"), text: $query).contentDirection(query)
            if !query.isEmpty {
                Button { query = "" } label: { Image(systemName: "xmark.circle.fill") }
            }
        }
        .padding(12)
        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
    }

    private var emptyView: some View {
        VStack(spacing: 12) {
            Image(systemName: query.isEmpty ? "folder" : "magnifyingglass")
                .font(.system(size: 32))
                .foregroundStyle(prefs.accentColor.opacity(0.65))
            Text(query.isEmpty ? phrase("Nothing inside this folder yet.", "این پوشه هنوز خالی است.") : phrase("No matching files", "فایلی پیدا نشد"))
                .font(.subheadline)
                .foregroundStyle(.secondary)
            if query.isEmpty && library.writable {
                HStack(spacing: 10) {
                    Button {
                        newFolderName = ""
                        showNewFolder = true
                    } label: {
                        Label(phrase("New folder", "پوشهٔ جدید"), systemImage: "folder.badge.plus")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(prefs.accentColor)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                    }
                    .buttonStyle(.plain)

                    Button {
                        Task {
                            do {
                                let id = try await library.create(parent: showAll ? "" : currentParent)
                                onOpen(id, true)
                            } catch { library.problem = error.localizedDescription }
                        }
                    } label: {
                        Label(phrase("New page", "صفحهٔ جدید"), systemImage: "doc.badge.plus")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                    }
                    .buttonStyle(.plain)
                }
                .padding(.top, 4)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 34)
        .padding(.horizontal, 18)
        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
    }

    private func folderTile(_ folder: TreeNode) -> some View {
        let targeted = dropTargetId == folder.id
        return Button {
            showAll = false
            stack.append(folder)
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Image(systemName: "folder.fill")
                        .font(.title3)
                        .foregroundStyle(prefs.accentColor)
                        .frame(width: 36, height: 36)
                        .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                    Spacer()
                    if library.writable {
                        nodeMenu(folder)
                    }
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(folder.name)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                        .contentDirection(folder.name)
                    Text(folder.children == 0
                         ? phrase("Empty", "خالی")
                         : phrase("\(folder.children) items", "\(folder.children) مورد"))
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
            .padding(13)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(targeted ? prefs.accentColor.opacity(0.10) : Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(targeted ? prefs.accentColor : Paper.border, lineWidth: targeted ? 1.6 : 0.7))
            .scaleEffect(targeted ? 1.03 : 1.0)
            .animation(prefs.reduceMotion ? nil : .spring(response: 0.25, dampingFraction: 0.8), value: targeted)
        }
        .buttonStyle(.plain)
        .modifier(DraggableModifier(enabled: library.writable, payload: folder.id))
        .simultaneousGesture(
            LongPressGesture(minimumDuration: 0.4)
                .onEnded { _ in
                    guard library.writable else { return }
                    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                    actionNode = folder
                }
        )
        .dropDestination(for: String.self) { items, _ in
            handleDrop(items, into: folder.id, name: folder.name)
        } isTargeted: { isOver in
            dropTargetId = isOver ? folder.id : (dropTargetId == folder.id ? nil : dropTargetId)
        }
    }

    private func docGroup(_ nodes: [TreeNode]) -> some View {
        VStack(spacing: 0) {
            ForEach(Array(nodes.enumerated()), id: \.element.id) { index, node in
                let targeted = dropTargetId == node.id
                HStack(spacing: 10) {
                    Button {
                        if node.folder {
                            showAll = false
                            stack.append(node)
                        } else if node.isDoc {
                            onOpen(node.id, library.writable)
                        } else if node.children > 0 {
                            showAll = false
                            stack.append(node)
                        }
                    } label: {
                        HStack(spacing: 12) {
                            PageIconView(
                                icon: prefs.showIcons ? node.icon : nil,
                                fallback: node.folder ? "folder.fill" : (node.type == "database" ? "tablecells" : "doc.text"),
                                boxSize: 36,
                                cornerRadius: prefs.smallRadius
                            )
                            VStack(alignment: .leading, spacing: 3) {
                                Text(node.name)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(.primary)
                                    .lineLimit(2)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .contentDirection(node.name)
                                if !node.preview.isEmpty {
                                    Text(node.preview)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                        .lineLimit(1)
                                        .contentDirection(node.preview)
                                }
                            }
                        }
                        .padding(.vertical, 11)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)

                    if node.children > 0 && !showAll && !node.folder {
                        Button { stack.append(node) } label: {
                            HStack(spacing: 4) {
                                Text("\(node.children)").font(.caption.monospacedDigit())
                                Image(systemName: "chevron.forward").font(.caption2)
                            }
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 5)
                            .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        }
                        .buttonStyle(.plain)
                    }

                    if library.writable {
                        nodeMenu(node)
                    }
                }
                .padding(.horizontal, 14)
                .background(targeted ? prefs.accentColor.opacity(0.10) : .clear)
                .modifier(DraggableModifier(enabled: library.writable, payload: node.id))
                .simultaneousGesture(
                    LongPressGesture(minimumDuration: 0.4)
                        .onEnded { _ in
                            guard library.writable else { return }
                            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                            actionNode = node
                        }
                )
                .dropDestination(for: String.self) { items, _ in
                    handleDrop(items, into: node.id, name: node.name)
                } isTargeted: { isOver in
                    dropTargetId = isOver ? node.id : (dropTargetId == node.id ? nil : dropTargetId)
                }

                if index < nodes.count - 1 { Divider().padding(.leading, 62) }
            }
        }
        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
    }

    private func nodeMenu(_ node: TreeNode) -> some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            actionNode = node
        } label: {
            Image(systemName: "ellipsis")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
                .frame(width: 28, height: 28)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func fileActionItems(_ node: TreeNode) -> [DSActionItem] {
        var items: [DSActionItem] = []
        if node.folder || node.children > 0 {
            items.append(DSActionItem(title: phrase("Open folder", "باز کردن"), subtitle: nil, icon: "folder", destructive: false) {
                showAll = false
                stack.append(node)
            })
        }
        if !node.folder && node.isDoc {
            items.append(DSActionItem(title: phrase("Open page", "باز کردن صفحه"), subtitle: nil, icon: "doc.text", destructive: false) {
                onOpen(node.id, library.writable)
            })
        }
        items.append(DSActionItem(title: phrase("New page inside", "صفحهٔ جدید داخل این مورد"), subtitle: nil, icon: "doc.badge.plus", destructive: false) {
            Task {
                do {
                    let id = try await library.create(parent: node.id)
                    onOpen(id, true)
                } catch { library.problem = error.localizedDescription }
            }
        })
        items.append(DSActionItem(title: phrase("Rename", "تغییر نام"), subtitle: nil, icon: "pencil", destructive: false) {
            renameTarget = node
        })
        items.append(DSActionItem(title: phrase("Duplicate", "کپی همینجا"), subtitle: nil, icon: "doc.on.doc", destructive: false) {
            Task {
                do { _ = try await library.copyItem(id: node.id, parent: node.parent) }
                catch { library.problem = error.localizedDescription }
            }
        })
        items.append(DSActionItem(title: phrase("Move or copy to…", "انتقال یا کپی به پوشه…"), subtitle: nil, icon: "folder.badge.gearshape", destructive: false) {
            moveTarget = node
        })
        items.append(DSActionItem(title: phrase("Delete", "حذف"), subtitle: phrase("Move to trash", "انتقال به سطل زباله"), icon: "trash", destructive: true) {
            trashTarget = node
        })
        return items
    }
}

private struct DraggableModifier: ViewModifier {
    let enabled: Bool
    let payload: String
    func body(content: Content) -> some View {
        if enabled { content.draggable(payload) }
        else { content }
    }
}

private struct MoveDestinationSheet: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    let item: TreeNode
    let nodes: [TreeNode]
    let onSelect: (String, Bool) -> Void
    @State private var copyMode = false

    private var invalidIds: Set<String> {
        var blocked: Set<String> = [item.id]
        var added = true
        while added {
            added = false
            for n in nodes where blocked.contains(n.parent) && !blocked.contains(n.id) {
                blocked.insert(n.id)
                added = true
            }
        }
        return blocked
    }

    private var targets: [TreeNode] {
        let blocked = invalidIds
        return nodes
            .filter { !blocked.contains($0.id) && ($0.folder || $0.isDoc) }
            .sorted { ($0.folder ? 0 : 1, $0.name) < ($1.folder ? 0 : 1, $1.name) }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 12) {
                    DesignSegmentedTabs(
                        selection: $copyMode,
                        options: [
                            (false, phrase("Move", "انتقال")),
                            (true, phrase("Copy", "کپی")),
                        ]
                    )

                    VStack(spacing: 8) {
                        destinationRow(id: "", title: phrase("Root (No folder)", "ریشه (بدون پوشه)"), icon: "tray.full", isFolder: true)
                        ForEach(targets) { node in
                            destinationRow(id: node.id, title: node.name, icon: node.folder ? "folder.fill" : "doc.text", isFolder: node.folder)
                        }
                    }
                }
                .padding(18)
            }
            .background(Paper.backdrop.ignoresSafeArea())
            .navigationTitle(phrase("“\(item.name)”", "«\(item.name)»"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(phrase("Cancel", "انصراف")) { dismiss() }
                }
            }
        }
    }

    private func destinationRow(id: String, title: String, icon: String, isFolder: Bool) -> some View {
        let sameParent = item.parent == id
        let disabled = !copyMode && sameParent
        return Button {
            onSelect(id, copyMode)
        } label: {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .foregroundStyle(isFolder ? prefs.accentColor : .secondary)
                    .frame(width: 30, height: 30)
                    .background((isFolder ? prefs.accentColor : .secondary).opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                Text(title)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.primary)
                    .lineLimit(1)
                    .contentDirection(title)
                Spacer()
                if sameParent {
                    Image(systemName: "checkmark.circle.fill")
                        .foregroundStyle(prefs.accentColor)
                }
            }
            .padding(12)
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous).strokeBorder(sameParent ? prefs.accentColor.opacity(0.45) : Paper.border, lineWidth: 0.7))
            .opacity(disabled ? 0.5 : 1)
        }
        .buttonStyle(.plain)
        .disabled(disabled)
    }
}

struct SettingsSheet: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    @State private var syncing = false
    @State private var synced = false
    @State private var showMCPSettings = false
    @State private var customColor = Color(uiColor: UIColor(hex: "#087f74")!)

    private let swatches: [(hex: String, label: String)] = [
        ("", "Teal"),
        ("#6857f0", "Violet"),
        ("#2563eb", "Cobalt"),
        ("#0d9488", "Jade"),
        ("#10b981", "Emerald"),
        ("#e11d48", "Rose"),
        ("#d97706", "Amber"),
        ("#9333ea", "Plum"),
    ]

    private let fonts: [(id: String, label: String)] = [
        ("vazir", "Vazirmatn"),
        ("estedad", "Estedad"),
        ("notosans", "Noto Sans Arabic"),
        ("ibm", "IBM Plex Sans Arabic"),
        ("kufi", "Noto Kufi Arabic"),
        ("naskh", "Noto Naskh Arabic"),
        ("amiri", "Amiri"),
        ("system", "System"),
    ]

    private let englishFonts: [(id: String, label: String)] = [
        ("", "Instrument Sans (Default)"),
        ("inter", "Inter"),
        ("geist", "Geist"),
        ("jakarta", "Plus Jakarta Sans"),
        ("sourceserif", "Source Serif 4"),
        ("jetbrains", "JetBrains Mono"),
        ("system", "System"),
        ("serif", "Serif"),
        ("mono", "Mono"),
    ]

    private func roleLabel(_ role: String) -> String {
        switch role {
        case "owner": return phrase("Owner", "مالک")
        case "editor": return phrase("Editor", "ویرایشگر")
        default: return phrase("Viewer", "فقط‌خواندنی")
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack {
                    Text(phrase("Settings", "تنظیمات"))
                        .font(.title2.bold())
                    Spacer()
                    Button { dismiss() } label: {
                        Image(systemName: "xmark")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(.secondary)
                            .frame(width: 32, height: 32)
                            .background(Paper.card, in: Circle())
                            .overlay(Circle().strokeBorder(Paper.border, lineWidth: 0.7))
                    }
                    .buttonStyle(.plain)
                }

                settingsSection(phrase("Appearance", "ظاهر")) {
                    VStack(alignment: .leading, spacing: 10) {
                        settingLabel("circle.lefthalf.filled", title: phrase("Theme", "تم"))
                        DesignSegmentedTabs(
                            selection: $prefs.theme,
                            options: [
                                ("system", phrase("System", "سیستم")),
                                ("light", phrase("Light", "روشن")),
                                ("dark", phrase("Dark", "تاریک")),
                            ],
                            embedded: true
                        )
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)

                    Divider().padding(.leading, 56)

                    VStack(alignment: .leading, spacing: 10) {
                        settingLabel("paintpalette", title: phrase("Accent color", "رنگ تاکیدی"))
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 10) {
                                ForEach(swatches, id: \.hex) { item in
                                    let active = prefs.accent == item.hex
                                    Button {
                                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                        prefs.accent = item.hex
                                    } label: {
                                        Circle()
                                            .fill(Paper.accent(hex: item.hex.isEmpty ? nil : item.hex))
                                            .frame(width: 28, height: 28)
                                            .overlay {
                                                if active {
                                                    Image(systemName: "checkmark")
                                                        .font(.caption.bold())
                                                        .foregroundStyle(.white)
                                                }
                                            }
                                            .overlay {
                                                Circle().strokeBorder(Color.primary.opacity(active ? 0.45 : 0.12), lineWidth: active ? 2 : 1)
                                            }
                                    }
                                    .buttonStyle(.plain)
                                }
                                ColorPicker("", selection: $customColor, supportsOpacity: false)
                                    .labelsHidden()
                                    .onChange(of: customColor) { color in
                                        if let hex = color.hexString { prefs.accent = hex }
                                    }
                            }
                            .padding(.vertical, 2)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)

                    Divider().padding(.leading, 56)

                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            settingLabel("square.on.square", title: phrase("Corner radius", "گردی گوشه‌ها"))
                            Spacer()
                            Text("\(Int(prefs.radius)) px")
                                .font(.caption.weight(.semibold).monospacedDigit())
                                .foregroundStyle(prefs.accentColor)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: max(5, prefs.smallRadius * 0.6), style: .continuous))
                        }
                        Slider(value: $prefs.radius, in: 4...20, step: 2)
                            .tint(prefs.accentColor)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)
                }

                settingsSection(phrase("Editor & Typography", "ویرایشگر و قلم")) {
                    HStack {
                        settingLabel("textformat", title: phrase("Persian font", "قلم فارسی"))
                        Spacer()
                        Menu {
                            ForEach(fonts, id: \.id) { f in
                                Button {
                                    prefs.font = f.id
                                } label: {
                                    if prefs.font == f.id {
                                        Label(f.label, systemImage: "checkmark")
                                    } else {
                                        Text(f.label)
                                    }
                                }
                            }
                        } label: {
                            HStack(spacing: 5) {
                                Text(fonts.first(where: { $0.id == prefs.font })?.label ?? prefs.font)
                                    .font(.subheadline.weight(.medium))
                                Image(systemName: "chevron.up.chevron.down")
                                    .font(.caption2)
                            }
                            .foregroundStyle(prefs.accentColor)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(prefs.accentColor.opacity(0.10), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        }
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 11)

                    Divider().padding(.leading, 56)

                    HStack {
                        settingLabel("a.magnify", title: phrase("English font", "قلم انگلیسی"))
                        Spacer()
                        Menu {
                            ForEach(englishFonts, id: \.id) { f in
                                Button {
                                    prefs.fontEn = f.id
                                } label: {
                                    if prefs.fontEn == f.id {
                                        Label(f.label, systemImage: "checkmark")
                                    } else {
                                        Text(f.label)
                                    }
                                }
                            }
                        } label: {
                            HStack(spacing: 5) {
                                Text(englishFonts.first(where: { $0.id == prefs.fontEn })?.label ?? prefs.fontEn)
                                    .font(.subheadline.weight(.medium))
                                    .lineLimit(1)
                                Image(systemName: "chevron.up.chevron.down")
                                    .font(.caption2)
                            }
                            .foregroundStyle(prefs.accentColor)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(prefs.accentColor.opacity(0.10), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        }
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 11)

                    Divider().padding(.leading, 56)

                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            settingLabel("textformat.size", title: phrase("Editor text size", "اندازهٔ متن ویرایشگر"))
                            Spacer()
                            Text("\(Int(prefs.fontSize)) px")
                                .font(.caption.weight(.semibold).monospacedDigit())
                                .foregroundStyle(prefs.accentColor)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: max(5, prefs.smallRadius * 0.6), style: .continuous))
                        }
                        Slider(value: $prefs.fontSize, in: 12...28, step: 1)
                            .tint(prefs.accentColor)
                        Text(phrase("Sample text in your chosen size · نمونه متن فارسی", "نمونهٔ متن فارسی و English در اندازهٔ انتخاب‌شده"))
                            .font(prefs.appFont(size: prefs.fontSize))
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.top, 2)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)

                    Divider().padding(.leading, 56)

                    Toggle(isOn: $prefs.showIcons) {
                        settingLabel("face.smiling", title: phrase("Show page icons", "نمایش آیکون صفحه‌ها"))
                    }
                    .tint(prefs.accentColor)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)

                    Divider().padding(.leading, 56)

                    Toggle(isOn: $prefs.showCovers) {
                        settingLabel("photo", title: phrase("Show cover images", "نمایش تصویر جلد صفحه‌ها"))
                    }
                    .tint(prefs.accentColor)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)

                    Divider().padding(.leading, 56)

                    Toggle(isOn: $prefs.reduceMotion) {
                        settingLabel("figure.walk.motion", title: phrase("Reduce motion", "کاهش حرکت‌ها"))
                    }
                    .tint(prefs.accentColor)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                }

                settingsSection(phrase("Notifications", "اعلان‌ها")) {
                    Toggle(isOn: $prefs.cardReminders) {
                        settingLabel("bell.badge.fill", title: phrase("Flashcard due reminders", "اعلان زمان مرور فلش‌کارت‌ها"))
                    }
                    .tint(prefs.accentColor)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)

                    if prefs.cardReminders && CardReminderScheduler.shared.authorizationStatus == .denied {
                        Divider().padding(.leading, 56)
                        Button {
                            if let url = URL(string: UIApplication.openSettingsURLString) {
                                UIApplication.shared.open(url)
                            }
                        } label: {
                            HStack(spacing: 12) {
                                settingLabel("bell.badge", title: phrase("Allow notifications in iOS Settings", "اجازهٔ اعلان در تنظیمات آیفون"))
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

                settingsSection(phrase("Workspace & Sync", "فضای کاری و همگام‌سازی")) {
                    HStack {
                        settingLabel(library.space == nil ? "iphone" : "square.stack.3d.up", title: phrase("Active space", "فضای فعال"))
                        Spacer()
                        Text(library.space?.name ?? phrase("On my iPhone", "روی آیفون من"))
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 11)

                    if let space = library.space {
                        Divider().padding(.leading, 56)
                        HStack {
                            settingLabel("person.badge.key", title: phrase("Access", "دسترسی"))
                            Spacer()
                            Text(roleLabel(space.role))
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 11)

                        Divider().padding(.leading, 56)
                        Button {
                            guard !syncing else { return }
                            syncing = true
                            synced = false
                            Task {
                                defer { syncing = false }
                                do {
                                    try await library.sync()
                                    synced = true
                                } catch { library.problem = error.localizedDescription }
                            }
                        } label: {
                            HStack {
                                settingLabel("arrow.triangle.2.circlepath", title: phrase("Sync now", "همگام‌سازی همین الان"))
                                Spacer()
                                if syncing { ProgressView() }
                                else if synced { Image(systemName: "checkmark.circle.fill").foregroundStyle(prefs.accentColor) }
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 11)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }

                if ServerClient.shared.hasSession {
                    settingsSection(phrase("AI & MCP", "اتصال هوشمند (MCP)")) {
                        Button {
                            UIImpactFeedbackGenerator(style: .light).impactOccurred()
                            showMCPSettings = true
                        } label: {
                            HStack {
                                settingLabel("sparkles", title: phrase("Connect ChatGPT, Claude & Gemini", "اتصال ChatGPT، Claude و Gemini"))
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

                Button(role: .destructive) {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    prefs.reset()
                } label: {
                    HStack {
                        Spacer()
                        Text(phrase("Reset settings to defaults", "بازنشانی تنظیمات به پیش‌فرض"))
                            .font(.subheadline.weight(.semibold))
                        Spacer()
                    }
                    .foregroundStyle(.red)
                    .padding(.vertical, 13)
                    .background(Color.red.opacity(0.10), in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Color.red.opacity(0.22), lineWidth: 0.7))
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 20)
            .padding(.top, 18)
            .padding(.bottom, 28)
        }
        .background(Paper.backdrop.ignoresSafeArea())
        .sheet(isPresented: $showMCPSettings) {
            MCPSettingsSheet()
                .tint(prefs.accentColor)
                .preferredColorScheme(prefs.colorScheme)
        }
        .onAppear {
            if !prefs.accent.isEmpty, let ui = UIColor(hex: prefs.accent) { customColor = Color(uiColor: ui) }
        }
        .onChange(of: prefs.theme) { _ in syncPrefs() }
        .onChange(of: prefs.accent) { _ in
            prefs.syncAppIcon()
            syncPrefs()
        }
        .onChange(of: prefs.appearancePreset) { _ in syncPrefs() }
        .onChange(of: prefs.radius) { _ in syncPrefs() }
        .onChange(of: prefs.font) { _ in syncPrefs() }
        .onChange(of: prefs.fontEn) { _ in syncPrefs() }
        .onChange(of: prefs.fontSize) { _ in syncPrefs() }
        .onChange(of: prefs.reduceMotion) { _ in syncPrefs() }
        .onChange(of: prefs.showIcons) { _ in syncPrefs() }
        .onChange(of: prefs.showCovers) { _ in syncPrefs() }
        .onChange(of: prefs.cardReminders) { enabled in
            syncPrefs()
            Task {
                if enabled {
                    _ = await CardReminderScheduler.shared.requestPermissionIfNeeded(force: true)
                }
                CardReminderScheduler.shared.reschedule(cards: library.flashcards, enabled: enabled)
            }
        }
    }

    private func settingsSection<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
                .padding(.horizontal, 4)

            VStack(spacing: 0) {
                content()
            }
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
        }
    }

    private func settingLabel(_ symbol: String, title: String) -> some View {
        HStack(spacing: 11) {
            Image(systemName: symbol)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(prefs.accentColor)
                .frame(width: 30, height: 30)
                .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
            Text(title)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(.primary)
        }
    }

    private func syncPrefs() { Task { await library.applyPreferences(prefs) } }
}

private struct DesignSegmentedTabs<T: Hashable>: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Binding var selection: T
    let options: [(value: T, label: String)]
    var embedded: Bool = false

    var body: some View {
        let radius = embedded ? max(8, prefs.smallRadius) : prefs.smallRadius
        let innerRadius = max(6, radius - 3)
        HStack(spacing: 4) {
            ForEach(Array(options.enumerated()), id: \.offset) { _, option in
                let active = selection == option.value
                Button {
                    UISelectionFeedbackGenerator().selectionChanged()
                    withAnimation(prefs.reduceMotion ? nil : .spring(response: 0.24, dampingFraction: 0.85)) {
                        selection = option.value
                    }
                } label: {
                    Text(option.label)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 7)
                        .foregroundStyle(active ? .white : .secondary)
                        .background {
                            if active {
                                RoundedRectangle(cornerRadius: innerRadius, style: .continuous)
                                    .fill(prefs.accentColor)
                            }
                        }
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(4)
        .background(embedded ? Paper.backdrop : Paper.card, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
    }
}

private extension Color {
    var hexString: String? {
        let ui = UIColor(self)
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        guard ui.getRed(&r, green: &g, blue: &b, alpha: &a) else { return nil }
        return String(format: "#%02x%02x%02x", Int(round(r * 255)), Int(round(g * 255)), Int(round(b * 255)))
    }
}

private struct MCPSettingsSheet: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    @State private var tokens: [MCPTokenInfo] = []
    @State private var loading = true
    @State private var busy = false
    @State private var newName = ""
    @State private var createdSecret: String?
    @State private var copied = ""
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack {
                    Text(phrase("AI & MCP", "اتصال هوشمند (MCP)"))
                        .font(.title2.bold())
                    Spacer()
                    Button { dismiss() } label: {
                        Image(systemName: "xmark")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(.secondary)
                            .frame(width: 32, height: 32)
                            .background(Paper.card, in: Circle())
                            .overlay(Circle().strokeBorder(Paper.border, lineWidth: 0.7))
                    }
                    .buttonStyle(.plain)
                }

                VStack(alignment: .leading, spacing: 10) {
                    Text(phrase("Remote MCP Server", "سرور Remote MCP"))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 4)

                    VStack(alignment: .leading, spacing: 12) {
                        HStack(spacing: 10) {
                            Text(ServerClient.shared.mcpURL)
                                .font(.footnote.monospaced())
                                .foregroundStyle(.primary)
                                .lineLimit(1)
                                .truncationMode(.middle)
                            Spacer()
                            Button {
                                UIPasteboard.general.string = ServerClient.shared.mcpURL
                                copied = "url"
                                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                            } label: {
                                Text(copied == "url" ? phrase("Copied", "کپی شد") : phrase("Copy", "کپی"))
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.white)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 6)
                                    .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(10)
                        .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))

                        Text(phrase(
                            "Paste this URL in ChatGPT or Claude Connectors and sign in with your Nevis username and password.",
                            "این آدرس را در بخش Connectors در ChatGPT یا Claude وارد کنید و با نام کاربری و رمز نویس خودتان وارد شوید."
                        ))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    }
                    .padding(14)
                    .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                }

                VStack(alignment: .leading, spacing: 10) {
                    Text(phrase("Personal MCP Tokens", "توکن‌های شخصی MCP"))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 4)

                    VStack(alignment: .leading, spacing: 12) {
                        HStack(spacing: 8) {
                            TextField(phrase("e.g. Gemini CLI or Cursor", "مثلاً Gemini CLI یا Cursor"), text: $newName)
                                .padding(.horizontal, 11)
                                .padding(.vertical, 9)
                                .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

                            Button {
                                createToken()
                            } label: {
                                HStack(spacing: 4) {
                                    if busy { ProgressView().tint(.white) }
                                    Text(phrase("Create", "ساخت"))
                                        .font(.subheadline.weight(.semibold))
                                }
                                .foregroundStyle(.white)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 9)
                                .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                            }
                            .buttonStyle(.plain)
                            .disabled(busy)
                        }

                        if let error {
                            Text(error)
                                .font(.caption)
                                .foregroundStyle(.red)
                        }

                        if let secret = createdSecret {
                            VStack(alignment: .leading, spacing: 8) {
                                Text(phrase("Copy this token now (shown once):", "این توکن را همین الان کپی کنید (فقط یک بار نمایش داده می‌شود):"))
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(prefs.accentColor)
                                Text(secret)
                                    .font(.caption.monospaced())
                                    .textSelection(.enabled)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                Button {
                                    UIPasteboard.general.string = secret
                                    copied = "secret"
                                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                } label: {
                                    Text(copied == "secret" ? phrase("Copied", "کپی شد") : phrase("Copy token", "کپی توکن"))
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(.white)
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 7)
                                        .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(12)
                            .background(prefs.accentColor.opacity(0.10), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        }

                        Divider()

                        if loading {
                            HStack { Spacer(); ProgressView(); Spacer() }.padding(.vertical, 10)
                        } else if tokens.isEmpty {
                            Text(phrase("No tokens yet.", "هنوز توکنی ساخته نشده است."))
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        } else {
                            ForEach(tokens) { tok in
                                HStack(spacing: 10) {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(tok.name)
                                            .font(.subheadline.weight(.semibold))
                                        Text(tok.prefix)
                                            .font(.caption2.monospaced())
                                            .foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    Button(role: .destructive) {
                                        revokeToken(tok.id)
                                    } label: {
                                        Text(phrase("Revoke", "لغو"))
                                            .font(.caption.weight(.semibold))
                                            .foregroundStyle(.red)
                                            .padding(.horizontal, 10)
                                            .padding(.vertical, 6)
                                            .background(Color.red.opacity(0.10), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                                    }
                                    .buttonStyle(.plain)
                                    .disabled(busy)
                                }
                                .padding(.vertical, 4)
                            }
                        }
                    }
                    .padding(14)
                    .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 20)
            .padding(.bottom, 28)
        }
        .background(Paper.backdrop.ignoresSafeArea())
        .task { await loadTokens() }
    }

    private func loadTokens() async {
        loading = true
        defer { loading = false }
        do { tokens = try await ServerClient.shared.listMCPTokens() }
        catch { self.error = error.localizedDescription }
    }

    private func createToken() {
        guard !busy else { return }
        busy = true
        error = nil
        let label = newName.trimmingCharacters(in: .whitespacesAndNewlines)
        Task { @MainActor in
            defer { busy = false }
            do {
                let res = try await ServerClient.shared.createMCPToken(name: label.isEmpty ? "MCP Client" : label)
                createdSecret = res.token
                tokens.insert(res.info, at: 0)
                newName = ""
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    private func revokeToken(_ id: String) {
        guard !busy else { return }
        busy = true
        error = nil
        Task { @MainActor in
            defer { busy = false }
            do {
                try await ServerClient.shared.revokeMCPToken(id: id)
                tokens.removeAll { $0.id == id }
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}
