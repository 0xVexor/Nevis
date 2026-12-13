import SwiftUI

struct TrashScreen: View {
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
                                    Text(WritingDirection.bidi(item.name, override: item.titleDir))
                                        .font(.subheadline.weight(.semibold))
                                        .lineLimit(1)
                                        .contentDirection(item.name, override: item.titleDir)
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

struct NewActionSheet: View {
    @EnvironmentObject private var prefs: AppPreferences
    let onNewPage: () -> Void
    let onTodoList: () -> Void
    let onDailyNote: () -> Void
    let onVoiceNote: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            VStack(spacing: 0) {
                row(phrase("New page", "صفحهٔ جدید"), subtitle: phrase("Blank document", "سند خالی"), icon: "doc.text", action: onNewPage)
                Divider().padding(.leading, 56)
                row(phrase("To-do list", "فهرست کارها"), subtitle: phrase("Today · This week · Later", "امروز · این هفته · بعداً"), icon: "checklist", action: onTodoList)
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

struct WorkspaceMenuSheet: View {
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

struct QuillFeatherShape: Shape {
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

struct QuillShaftShape: Shape {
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
