import SwiftUI

struct HomePagesTab: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    @Binding var search: String
    @Binding var showTrash: Bool
    @Binding var actionPage: PageSummary?
    let onOpen: (PageSummary) -> Void

    var body: some View {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        let matches = library.pages.filter { query.isEmpty || $0.name.localizedStandardContains(query) || $0.preview.localizedStandardContains(query) }
        VStack(alignment: .leading, spacing: 14) {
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
                    .padding(.bottom, 116)
                }
                .scrollDismissesKeyboard(.interactively)
            }
        }
    }

    private func recentRow(_ page: PageSummary) -> some View {
        Button { onOpen(page) } label: {
            HStack(spacing: 12) {
                PageIconView(icon: prefs.showIcons ? page.icon : nil, fallback: "doc.text", boxSize: 36, cornerRadius: prefs.smallRadius)
                VStack(alignment: .leading, spacing: 3) {
                    Text(WritingDirection.bidi(page.name, override: page.titleDir))
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentDirection(page.name, override: page.titleDir)
                    if !page.preview.isEmpty {
                        Text(WritingDirection.bidi(page.preview, override: page.previewDir))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .contentDirection(page.preview, override: page.previewDir)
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
}
