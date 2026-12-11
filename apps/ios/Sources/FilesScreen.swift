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
            .padding(.bottom, 116)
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
                            onOpen(node.id, false)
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
                onOpen(node.id, false)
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
