import SwiftUI

struct AccountSheet: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    @State private var signedIn = ServerClient.shared.hasSession
    @State private var spaces: [ServerWorkspace] = []
    @State private var user = ""
    @State private var password = ""
    @State private var showPassword = false
    @State private var error: String?
    @State private var busy = false
    @State private var switchingId: String?
    @State private var manageTarget: ServerWorkspace?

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
                    Text(signedIn ? phrase("Account & Workspaces", "حساب و فضاهای کاری") : phrase("Nevis Cloud", "حساب ابری نویس"))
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
                    .disabled(busy)
                }

                if let error {
                    HStack(spacing: 10) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .foregroundStyle(.red)
                        Text(error)
                            .font(.subheadline)
                            .foregroundStyle(.red)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(14)
                    .background(Color.red.opacity(0.10), in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Color.red.opacity(0.25), lineWidth: 0.7))
                }

                if signedIn {
                    signedInContent
                } else {
                    signInContent
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 20)
            .padding(.bottom, 28)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(
            ZStack(alignment: .top) {
                Paper.backdrop.ignoresSafeArea()
                RadialGradient(
                    colors: [prefs.accentColor.opacity(0.14), .clear],
                    center: .top,
                    startRadius: 10,
                    endRadius: 320
                )
                .ignoresSafeArea()
            }
        )
        .disabled(busy)
        .tint(prefs.accentColor)
        .interactiveDismissDisabled(busy)
        .task { if signedIn { perform { try await load() } } }
        .sheet(item: $manageTarget) { target in
            WorkspaceManageSheet(
                space: target,
                roleTitle: roleLabel(target.role),
                onRename: { newName in
                    let saved = try await ServerClient.shared.renameWorkspace(id: target.id, name: newName)
                    if let idx = spaces.firstIndex(where: { $0.id == target.id }) {
                        let old = spaces[idx]
                        spaces[idx] = ServerWorkspace(id: old.id, name: saved, role: old.role)
                    }
                    library.updateWorkspaceName(saved, for: target.id)
                },
                onDelete: {
                    try await ServerClient.shared.deleteWorkspace(id: target.id)
                    spaces.removeAll { $0.id == target.id }
                    try await library.handleDeletedWorkspace(target.id)
                }
            )
            .tint(prefs.accentColor)
            .preferredColorScheme(prefs.colorScheme)
            .presentationDetents([.height(270), .medium])
            .presentationDragIndicator(.visible)
        }
    }

    private var signInContent: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(spacing: 12) {
                ZStack {
                    RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous)
                        .fill(prefs.accentColor.opacity(0.14))
                        .frame(width: 62, height: 62)
                        .overlay(
                            RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous)
                                .strokeBorder(prefs.accentColor.opacity(0.25), lineWidth: 0.8)
                        )
                    Image("Quill")
                        .renderingMode(.template)
                        .resizable()
                        .scaledToFit()
                        .foregroundStyle(prefs.accentColor)
                        .frame(width: 30, height: 30)
                }

                VStack(spacing: 5) {
                    Text(phrase("Welcome to Nevis Cloud", "به حساب ابری نویس خوش آمدید"))
                        .font(.title3.bold())
                        .multilineTextAlignment(.center)
                    Text(phrase("Sync pages, flashcards, and checklists seamlessly across iPhone and desktop.", "صفحه‌ها، فلش‌کارت‌ها و چک‌لیست‌هایت را بین آیفون و دسکتاپ همگام نگه دار."))
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 18)
            .padding(.horizontal, 16)
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 10) {
                    Image(systemName: "person")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(prefs.accentColor)
                        .frame(width: 24)
                    TextField(phrase("Username", "نام کاربری"), text: $user)
                        .textContentType(.username)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 11)
                .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

                HStack(spacing: 10) {
                    Image(systemName: "lock")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(prefs.accentColor)
                        .frame(width: 24)
                    Group {
                        if showPassword {
                            TextField(phrase("Password", "رمز عبور"), text: $password)
                        } else {
                            SecureField(phrase("Password", "رمز عبور"), text: $password)
                        }
                    }
                    .textContentType(.password)

                    Button {
                        showPassword.toggle()
                    } label: {
                        Image(systemName: showPassword ? "eye.slash" : "eye")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 11)
                .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

                Button {
                    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                    perform {
                        try await ServerClient.shared.signIn(username: user, password: password)
                        password = ""
                        signedIn = true
                        try await load()
                        if library.space == nil, spaces.count == 1 {
                            try await library.select(spaces[0])
                            dismiss()
                        }
                    }
                } label: {
                    HStack(spacing: 8) {
                        Spacer()
                        if busy {
                            ProgressView().tint(.white)
                        } else {
                            Image(systemName: "arrow.right.circle.fill")
                                .font(.subheadline.weight(.semibold))
                        }
                        Text(phrase("Sign in to Nevis Cloud", "ورود به حساب ابری نویس"))
                            .font(.subheadline.weight(.semibold))
                        Spacer()
                    }
                    .foregroundStyle(.white)
                    .padding(.vertical, 13)
                    .background(
                        (user.isEmpty || password.isEmpty) ? prefs.accentColor.opacity(0.45) : prefs.accentColor,
                        in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous)
                    )
                }
                .buttonStyle(.plain)
                .disabled(user.isEmpty || password.isEmpty)
                .padding(.top, 2)
            }
            .padding(14)
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

            sectionCard(phrase("Device", "دستگاه")) {
                workspaceRow(
                    id: "__local__",
                    icon: "iphone",
                    monogram: nil,
                    title: phrase("On my iPhone", "روی آیفون من"),
                    subtitle: phrase("Offline workspace before sign-in", "فضای آفلاین پیش از ورود"),
                    selected: library.space == nil
                ) {
                    switchingId = "__local__"
                    perform { try await library.select(nil); dismiss() }
                }
            }
        }
    }

    private var signedInContent: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(phrase("Workspaces", "فضاهای کاری"))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button {
                        perform { try await load() }
                    } label: {
                        if busy && switchingId == nil {
                            ProgressView().controlSize(.mini)
                        } else {
                            HStack(spacing: 4) {
                                Image(systemName: "arrow.clockwise")
                                Text(phrase("Refresh", "به‌روزرسانی"))
                            }
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(prefs.accentColor)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 4)
                            .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: max(5, prefs.smallRadius * 0.65), style: .continuous))
                        }
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 4)

                VStack(spacing: 0) {
                    if spaces.isEmpty && busy {
                        HStack {
                            Spacer()
                            ProgressView()
                            Spacer()
                        }
                        .padding(.vertical, 24)
                    } else if spaces.isEmpty {
                        HStack(spacing: 10) {
                            Image(systemName: "icloud.slash")
                                .foregroundStyle(.secondary)
                            Text(phrase("No cloud workspaces found.", "هنوز فضای ابری‌ای پیدا نشد."))
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(16)
                    } else {
                        ForEach(Array(spaces.enumerated()), id: \.element.id) { index, space in
                            let letter = String(space.name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(1)).uppercased()
                            HStack(spacing: 4) {
                                workspaceRow(
                                    id: space.id,
                                    icon: "icloud.fill",
                                    monogram: letter.isEmpty ? nil : letter,
                                    title: space.name,
                                    subtitle: "\(roleLabel(space.role)) · \(phrase("Nevis Cloud", "نویس ابری"))",
                                    selected: library.space?.id == space.id
                                ) {
                                    switchingId = space.id
                                    perform { try await library.select(space); dismiss() }
                                }

                                if space.role == "owner" {
                                    Button {
                                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                        manageTarget = space
                                    } label: {
                                        Image(systemName: "ellipsis")
                                            .font(.subheadline.weight(.semibold))
                                            .foregroundStyle(.secondary)
                                            .frame(width: 32, height: 32)
                                            .background(Paper.backdrop.opacity(0.7), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                                    }
                                    .buttonStyle(.plain)
                                    .padding(.trailing, 10)
                                }
                            }
                            if index < spaces.count - 1 {
                                Divider().padding(.leading, 60)
                            }
                        }
                    }
                }
                .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
            }

            sectionCard(phrase("Device", "دستگاه")) {
                workspaceRow(
                    id: "__local__",
                    icon: "iphone",
                    monogram: nil,
                    title: phrase("On my iPhone", "روی آیفون من"),
                    subtitle: phrase("Offline workspace on this device", "فضای آفلاین روی این دستگاه"),
                    selected: library.space == nil
                ) {
                    switchingId = "__local__"
                    perform { try await library.select(nil); dismiss() }
                }
            }

            Button(role: .destructive) {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                switchingId = "__signout__"
                perform {
                    try await library.select(nil)
                    try await ServerClient.shared.signOut()
                    spaces = []
                    signedIn = false
                }
            } label: {
                HStack(spacing: 8) {
                    Spacer()
                    Image(systemName: "rectangle.portrait.and.arrow.right")
                        .font(.subheadline.weight(.semibold))
                    Text(phrase("Sign out", "خروج از حساب"))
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
    }

    private func sectionCard<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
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

    private func workspaceRow(
        id: String,
        icon: String,
        monogram: String?,
        title: String,
        subtitle: String,
        selected: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            action()
        } label: {
            HStack(spacing: 12) {
                Group {
                    if let monogram {
                        Text(monogram)
                            .font(.subheadline.weight(.bold))
                            .foregroundStyle(selected ? .white : prefs.accentColor)
                    } else {
                        Image(systemName: icon)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(selected ? .white : prefs.accentColor)
                    }
                }
                .frame(width: 34, height: 34)
                .background(
                    selected ? prefs.accentColor : prefs.accentColor.opacity(0.12),
                    in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous)
                )

                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                        .contentDirection(title)
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }

                Spacer(minLength: 4)

                if switchingId == id && busy {
                    ProgressView().controlSize(.small)
                } else if selected {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.body)
                        .foregroundStyle(prefs.accentColor)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func load() async throws { spaces = try await ServerClient.shared.workspaces() }

    private func perform(_ operation: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return }
        busy = true
        error = nil
        Task { @MainActor in
            defer { busy = false; switchingId = nil }
            do { try await operation() } catch { self.error = error.localizedDescription }
        }
    }
}

private struct WorkspaceManageSheet: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    let space: ServerWorkspace
    let roleTitle: String
    let onRename: (String) async throws -> Void
    let onDelete: () async throws -> Void

    private enum Mode { case actions, rename, delete }
    @State private var mode: Mode = .actions
    @State private var draft = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                let letter = String(space.name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(1)).uppercased()
                Text(letter.isEmpty ? "W" : letter)
                    .font(.headline.weight(.bold))
                    .foregroundStyle(prefs.accentColor)
                    .frame(width: 40, height: 40)
                    .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))

                VStack(alignment: .leading, spacing: 2) {
                    Text(space.name)
                        .font(.headline)
                        .lineLimit(1)
                        .contentDirection(space.name)
                    Text(roleTitle)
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
                .disabled(busy)
            }

            if let error {
                Text(error)
                    .font(.caption)
                    .foregroundStyle(.red)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }

            switch mode {
            case .actions:
                VStack(spacing: 0) {
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        draft = space.name
                        withAnimation(prefs.reduceMotion ? nil : .easeOut(duration: 0.18)) { mode = .rename }
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "pencil")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(prefs.accentColor)
                                .frame(width: 32, height: 32)
                                .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                            Text(phrase("Rename workspace", "تغییر نام فضای کاری"))
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(.primary)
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

                    Divider().padding(.leading, 58)

                    Button(role: .destructive) {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        withAnimation(prefs.reduceMotion ? nil : .easeOut(duration: 0.18)) { mode = .delete }
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "trash")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.red)
                                .frame(width: 32, height: 32)
                                .background(Color.red.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                            Text(phrase("Delete workspace", "حذف فضای کاری"))
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(.red)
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
                .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

            case .rename:
                VStack(alignment: .leading, spacing: 12) {
                    TextField(phrase("Workspace name", "نام فضای کاری"), text: $draft)
                        .contentDirection(draft)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

                    HStack(spacing: 10) {
                        Button {
                            withAnimation(prefs.reduceMotion ? nil : .easeOut(duration: 0.16)) { mode = .actions }
                        } label: {
                            Text(phrase("Cancel", "انصراف"))
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.secondary)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 10)
                                .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .disabled(busy)

                        Button {
                            let next = draft.trimmingCharacters(in: .whitespacesAndNewlines)
                            guard !next.isEmpty, !busy else { return }
                            busy = true
                            error = nil
                            Task { @MainActor in
                                defer { busy = false }
                                do { try await onRename(next); dismiss() }
                                catch { self.error = error.localizedDescription }
                            }
                        } label: {
                            HStack(spacing: 6) {
                                if busy { ProgressView().tint(.white) }
                                Text(phrase("Save", "ذخیره"))
                                    .font(.subheadline.weight(.semibold))
                            }
                            .foregroundStyle(.white)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                            .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .disabled(busy || draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
                .padding(14)
                .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

            case .delete:
                VStack(alignment: .leading, spacing: 12) {
                    Text(phrase("“\(space.name)” and all of its cloud pages will be permanently deleted.", "«\(space.name)» و تمام صفحه‌های ابری آن برای همیشه حذف می‌شوند."))
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, alignment: .leading)

                    HStack(spacing: 10) {
                        Button {
                            withAnimation(prefs.reduceMotion ? nil : .easeOut(duration: 0.16)) { mode = .actions }
                        } label: {
                            Text(phrase("Cancel", "انصراف"))
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.secondary)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 10)
                                .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .disabled(busy)

                        Button(role: .destructive) {
                            guard !busy else { return }
                            busy = true
                            error = nil
                            Task { @MainActor in
                                defer { busy = false }
                                do { try await onDelete(); dismiss() }
                                catch { self.error = error.localizedDescription }
                            }
                        } label: {
                            HStack(spacing: 6) {
                                if busy { ProgressView().tint(.white) }
                                Text(phrase("Delete", "حذف"))
                                    .font(.subheadline.weight(.semibold))
                            }
                            .foregroundStyle(.white)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                            .background(Color.red, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .disabled(busy)
                    }
                }
                .padding(14)
                .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Color.red.opacity(0.25), lineWidth: 0.7))
            }

            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .padding(.top, 20)
        .padding(.bottom, 12)
        .background(Paper.backdrop.ignoresSafeArea())
        .interactiveDismissDisabled(busy)
    }
}
