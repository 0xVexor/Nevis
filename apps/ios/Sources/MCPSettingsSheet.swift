import SwiftUI

struct MCPSettingsSheet: View {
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
