import SwiftUI

struct TreeNode: Codable, Identifiable {
    let id, parent, title, kind, type, preview: String
    let icon: String?
    let titleDir: String?
    let previewDir: String?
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

struct DraggableModifier: ViewModifier {
    let enabled: Bool
    let payload: String
    func body(content: Content) -> some View {
        if enabled { content.draggable(payload) }
        else { content }
    }
}

struct MoveDestinationSheet: View {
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
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Text(phrase("“\(item.name)”", "«\(item.name)»"))
                    .font(.headline.weight(.bold))
                    .foregroundStyle(.primary)
                    .lineLimit(1)
                Spacer()
                DSCloseButton { dismiss() }
            }
            .padding(.horizontal, 18)
            .padding(.top, 18)
            .padding(.bottom, 10)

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
                .padding(.horizontal, 18)
                .padding(.bottom, 22)
            }
        }
        .background(Paper.backdrop.ignoresSafeArea())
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
