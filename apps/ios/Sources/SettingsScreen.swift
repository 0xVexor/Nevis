import SwiftUI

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
