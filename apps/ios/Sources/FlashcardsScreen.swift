import SwiftUI

struct FlashcardsScreen: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    let onOpen: (String, Bool) -> Void
    @ObservedObject private var reminders = CardReminderScheduler.shared

    private struct ActiveSession: Identifiable {
        let id = UUID()
        let title: String
        let titleDir: String?
        let cards: [FlashcardItem]
    }

    @State private var session: ActiveSession?
    @State private var deckData: DeckRowsPayload?
    @State private var tagId = ""
    @State private var query = ""
    @AppStorage("nevis.flashcards.sort") private var sort = "title"
    @AppStorage("nevis.flashcards.closed") private var closedRaw = ""

    private var closedIds: [String] { closedRaw.split(separator: ",").map(String.init).filter { !$0.isEmpty } }

    /// Changes when the cards, their schedule, or a deck-list choice changes: the deck rows are loaded again.
    private var deckKey: String {
        var h = Hasher()
        for c in library.flashcards { h.combine(c.id); h.combine(c.pageId); h.combine(c.due); h.combine(c.learned); h.combine(c.tags ?? []) }
        h.combine(library.pages.count)
        return "\(h.finalize())|\(tagId)|\(query)|\(sort)|\(closedRaw)"
    }

    private func loadDecks() async {
        deckData = try? await library.deckRows(tagId: tagId, query: query, sort: sort, closed: closedIds)
    }

    private func toggleGroup(_ id: String) {
        var ids = closedIds
        if let i = ids.firstIndex(of: id) { ids.remove(at: i) } else { ids.append(id) }
        closedRaw = ids.joined(separator: ",")
    }

    /// Starts a session: a deck's own due cards (or all its cards to practice), a group's due cards, or (empty scope) all shown decks.
    private func startReview(scope: String, group: Bool, title: String, titleDir: String? = nil, practice: Bool = false) {
        Task {
            let byId = Dictionary(library.flashcards.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
            var cards: [FlashcardItem]
            if practice {
                cards = library.flashcards.filter { $0.pageId == scope }.sorted { $0.dueAt < $1.dueAt }
            } else {
                let ids = (try? await library.deckQueue(scope: scope, group: group, tagId: deckData?.tagId ?? "")) ?? []
                cards = ids.compactMap { byId[$0] }
            }
            if !cards.isEmpty { session = ActiveSession(title: title, titleDir: titleDir, cards: cards) }
        }
    }

    private var dueCards: [FlashcardItem] {
        library.flashcards
            .filter(\.due)
            .sorted { $0.dueAt < $1.dueAt }
    }

    private var todayCount: Int {
        let cal = Calendar.current
        return library.reviewTimes.filter { cal.isDateInToday(Date(timeIntervalSince1970: $0 / 1000)) }.count
    }

    private var tomorrowDueCount: Int {
        let now = Date().timeIntervalSince1970 * 1000
        let endTomorrow = Calendar.current.date(byAdding: .day, value: 2, to: Calendar.current.startOfDay(for: Date()))?.timeIntervalSince1970 ?? 0
        return library.flashcards.filter { !$0.due && $0.dueAt > now && $0.dueAt <= endTomorrow * 1000 }.count
    }

    private var streakDays: Int {
        let cal = Calendar.current
        let days = Set(library.reviewTimes.map { cal.startOfDay(for: Date(timeIntervalSince1970: $0 / 1000)) })
        var cursor = cal.startOfDay(for: Date())
        if !days.contains(cursor), let yesterday = cal.date(byAdding: .day, value: -1, to: cursor) {
            cursor = yesterday
        }
        var count = 0
        while days.contains(cursor) {
            count += 1
            guard let prev = cal.date(byAdding: .day, value: -1, to: cursor) else { break }
            cursor = prev
        }
        return count
    }

    private var activityBars: [(day: Date, count: Int, isToday: Bool)] {
        let cal = Calendar.current
        let today = cal.startOfDay(for: Date())
        var buckets: [Date: Int] = [:]
        for ms in library.reviewTimes {
            let d = cal.startOfDay(for: Date(timeIntervalSince1970: ms / 1000))
            buckets[d, default: 0] += 1
        }
        return (0..<14).reversed().compactMap { offset in
            guard let day = cal.date(byAdding: .day, value: -offset, to: today) else { return nil }
            return (day, buckets[day] ?? 0, offset == 0)
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            DSNavigationBar(onBack: { dismiss() })
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(phrase("Flashcards", "فلش‌کارت‌ها"))
                            .font(.largeTitle.bold())
                        Text(phrase("Every toggle block becomes a card: its title asks, its body answers.", "هر بلوک بازشو (Toggle) یک کارت است: تیتر می‌پرسد و متن داخل پاسخ می‌دهد."))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }

                    if library.flashcards.isEmpty {
                        emptyState
                    } else {
                        todayHero
                        statsGrid
                        activityCard
                        decksSection
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 4)
                .padding(.bottom, 28)
            }
        }
        .background(Paper.backdrop.ignoresSafeArea())
        .nevisNavigationContainer()
        .task {
            if prefs.cardReminders {
                _ = await CardReminderScheduler.shared.requestPermissionIfNeeded(force: false)
                CardReminderScheduler.shared.reschedule(cards: library.flashcards, enabled: true)
            }
            launchRequestedCardIfNeeded()
        }
        .task(id: deckKey) { await loadDecks() }
        .onChange(of: reminders.requestedCardId) { _ in
            launchRequestedCardIfNeeded()
        }
        .fullScreenCover(item: $session) { current in
            FlashcardReviewModal(
                title: current.title,
                titleDir: current.titleDir,
                initialCards: current.cards,
                onOpenSource: { pageId in
                    session = nil
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                        onOpen(pageId, false)
                    }
                }
            )
            .preferredColorScheme(prefs.colorScheme)
            .tint(prefs.accentColor)
        }
    }

    private func launchRequestedCardIfNeeded() {
        guard let targetId = reminders.requestedCardId else { return }
        reminders.requestedCardId = nil
        if let target = library.flashcards.first(where: { $0.id == targetId }) {
            let rest = dueCards.filter { $0.id != target.id }
            session = ActiveSession(title: target.deckTitle, titleDir: target.pageTitleDir, cards: [target] + rest)
        } else if !dueCards.isEmpty {
            session = ActiveSession(title: phrase("All decks", "همهٔ دسته‌ها"), titleDir: nil, cards: dueCards)
        }
    }

    private var emptyState: some View {
        VStack(spacing: 12) {
            ZStack {
                Circle()
                    .fill(prefs.accentColor.opacity(0.12))
                    .frame(width: 68, height: 68)
                Image(systemName: "rectangle.on.rectangle.angled")
                    .font(.system(size: 28, weight: .semibold))
                    .foregroundStyle(prefs.accentColor)
            }
            Text(phrase("No flashcards yet", "هنوز فلش‌کارتی نساخته‌اید"))
                .font(.headline)
            Text(phrase("Add a Toggle block to any page using + in the editor. Put the question in the heading and the answer inside.", "در هر صفحه‌ای با دکمهٔ + یک «بازشو / Toggle» اضافه کنید؛ تیتر آن سؤال و محتوای داخلش جواب می‌شود."))
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .lineSpacing(3)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 36)
        .padding(.horizontal, 22)
        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
    }

    private var todayHero: some View {
        let count = deckData.map { $0.tagId.isEmpty ? dueCards.count : $0.dueCount } ?? dueCards.count
        let minutes = max(1, Int((Double(count) * 8.0 / 60.0).rounded()))
        return ZStack(alignment: .bottomTrailing) {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 8) {
                    Label(
                        count == 0 ? phrase("Up to date", "به‌روز") : phrase("Ready to study", "آمادهٔ مرور"),
                        systemImage: count == 0 ? "checkmark.seal.fill" : "sparkles"
                    )
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(prefs.accentColor)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))

                    Spacer()

                    if count > 0 {
                        Text(phrase("~\(minutes) min", "حدود \(minutes) دقیقه"))
                            .font(.caption2.weight(.medium))
                            .foregroundStyle(.secondary)
                    }
                }

                VStack(alignment: .leading, spacing: 4) {
                    Text(
                        count == 0
                            ? phrase("All cards reviewed!", "همهٔ کارت‌ها مرور شده‌اند")
                            : (count == 1
                               ? phrase("1 card waiting", "۱ کارت در انتظار مرور")
                               : phrase("\(count) cards waiting", "\(count) کارت در انتظار مرور"))
                    )
                    .font(.title2.bold())

                    if let first = dueCards.first {
                        Text(WritingDirection.bidi(first.question, override: first.questionDir))
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .lineLimit(2)
                            .contentDirection(first.question, override: first.questionDir)
                    } else {
                        Text(phrase("Take a break or review any deck directly below.", "آفرین! از فهرست پایین هم می‌توانید هر دسته را مرور کنید."))
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }

                if count > 0 {
                    Button {
                        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                        if deckData?.tagId.isEmpty ?? true {
                            session = ActiveSession(title: phrase("All decks", "همهٔ دسته‌ها"), titleDir: nil, cards: dueCards)
                        } else {
                            startReview(scope: "", group: true, title: phrase("All decks", "همهٔ دسته‌ها"))
                        }
                    } label: {
                        HStack(spacing: 8) {
                            Image(systemName: "play.fill")
                                .font(.caption)
                            Text(phrase("Start review", "شروع مرور"))
                                .font(.subheadline.weight(.bold))
                        }
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 12)
                        .background(
                            LinearGradient(
                                colors: [prefs.accentColor, prefs.accentColor.opacity(0.84)],
                                startPoint: .topLeading,
                                endPoint: .bottomTrailing
                            ),
                            in: RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous)
                        )
                        .shadow(color: prefs.accentColor.opacity(0.28), radius: 10, y: 4)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(18)
        }
        .background(
            LinearGradient(
                colors: [Paper.card, prefs.accentColor.opacity(0.07)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            ),
            in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous)
                .strokeBorder(prefs.accentColor.opacity(0.24), lineWidth: 1)
        )
        .shadow(color: prefs.accentColor.opacity(0.08), radius: 14, y: 6)
    }

    private var statsGrid: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
            statTile(value: "\(todayCount)", label: phrase("Reviewed today", "مرور امروز"), icon: "sun.max.fill", tint: .orange)
            statTile(value: "\(streakDays)", label: phrase("Day streak", "توالی روزانه"), icon: "flame.fill", tint: .red)
            statTile(value: "\(tomorrowDueCount)", label: phrase("Due tomorrow", "سررسید فردا"), icon: "calendar", tint: .blue)
            statTile(value: "\(library.reviewTimes.count)", label: phrase("Total reviews", "کل مرورها"), icon: "chart.bar.fill", tint: prefs.accentColor)
        }
    }

    private func statTile(value: String, label: String, icon: String, tint: Color) -> some View {
        HStack(spacing: 10) {
            Image(systemName: icon)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(tint)
                .frame(width: 34, height: 34)
                .background(tint.opacity(0.13), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
            VStack(alignment: .leading, spacing: 1) {
                Text(value)
                    .font(.headline.monospacedDigit())
                Text(label)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
        }
        .padding(12)
        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
    }

    private var activityCard: some View {
        let bars = activityBars
        let peak = max(1, bars.map(\.count).max() ?? 1)
        let recentSum = bars.reduce(0) { $0 + $1.count }
        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(phrase("Last 14 days", "۱۴ روز گذشته"))
                    .font(.subheadline.weight(.semibold))
                Spacer()
                Text(phrase("\(recentSum) reviews", "\(recentSum) مرور"))
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(.secondary)
            }

            HStack(alignment: .bottom, spacing: 6) {
                ForEach(Array(bars.enumerated()), id: \.offset) { _, bar in
                    let ratio = bar.count > 0 ? max(0.18, Double(bar.count) / Double(peak)) : 0.08
                    RoundedRectangle(cornerRadius: max(3, prefs.smallRadius * 0.4), style: .continuous)
                        .fill(bar.count > 0 ? prefs.accentColor.opacity(bar.isToday ? 1.0 : 0.65) : Paper.border.opacity(0.65))
                        .frame(maxWidth: .infinity)
                        .frame(height: max(5, 42 * ratio))
                }
            }
            .frame(height: 44, alignment: .bottom)
        }
        .padding(14)
        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
    }

    private var decksSection: some View {
        let rows = deckData?.rows ?? []
        let tags = deckData?.tags ?? []
        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(phrase("Decks", "دسته‌ها"))
                    .font(.headline)
                Spacer()
                Menu {
                    Picker(phrase("Sort decks", "ترتیب دسته‌ها"), selection: $sort) {
                        Text(phrase("By title", "بر اساس عنوان")).tag("title")
                        Text(phrase("Most due first", "بیشترین کارت آماده اول")).tag("due")
                        Text(phrase("Last reviewed first", "آخرین مرور اول")).tag("recent")
                    }
                } label: {
                    Image(systemName: "arrow.up.arrow.down")
                        .font(.subheadline.weight(.semibold))
                        .frame(width: 32, height: 32)
                }
                .accessibilityLabel(phrase("Sort decks", "ترتیب دسته‌ها"))
            }

            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField(phrase("Find a deck", "یافتن دسته"), text: $query)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                if !query.isEmpty {
                    Button { query = "" } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                        .buttonStyle(.plain)
                        .accessibilityLabel(phrase("Clear", "پاک کردن"))
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

            if !tags.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        tagChip(id: "", label: phrase("All decks", "همهٔ دسته‌ها"))
                        ForEach(tags) { tag in tagChip(id: tag.id, label: "#" + tag.name) }
                    }
                }
            }

            VStack(spacing: 0) {
                if rows.isEmpty {
                    Text(phrase("No deck matches", "دسته‌ای پیدا نشد"))
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 20)
                }
                ForEach(Array(rows.enumerated()), id: \.element.rowId) { index, deck in
                    deckRow(deck)
                        .padding(.leading, 14 + CGFloat(deck.depth) * 18)
                        .padding(.trailing, 14)
                        .padding(.vertical, 12)
                    if index < rows.count - 1 {
                        Divider().padding(.leading, 62 + CGFloat(deck.depth) * 18)
                    }
                }
            }
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
        }
    }

    private func tagChip(id: String, label: String) -> some View {
        let active = (deckData?.tagId ?? tagId) == id
        return Button {
            tagId = active && !id.isEmpty ? "" : id
        } label: {
            Text(label)
                .font(.caption.weight(.semibold))
                .lineLimit(1)
                .foregroundStyle(active ? .white : prefs.accentColor)
                .padding(.horizontal, 11)
                .padding(.vertical, 6)
                .background(active ? prefs.accentColor : prefs.accentColor.opacity(0.12), in: Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? .isSelected : [])
    }

    @ViewBuilder
    private func deckRow(_ deck: DeckRow) -> some View {
        HStack(spacing: 12) {
            if deck.isGroup {
                Button {
                    toggleGroup(deck.id)
                } label: {
                    Image(systemName: deck.open ? "folder.fill" : "folder")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(prefs.accentColor)
                        .frame(width: 36, height: 36)
                        .background(prefs.accentColor.opacity(0.1), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(deck.open ? phrase("Close", "بستن") : phrase("Open", "باز کردن"))
            } else {
                Button {
                    onOpen(deck.id, false)
                } label: {
                    PageIconView(icon: prefs.showIcons ? deck.icon : nil, fallback: "rectangle.on.rectangle", boxSize: 36, cornerRadius: prefs.smallRadius)
                }
                .buttonStyle(.plain)
            }

            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(WritingDirection.bidi(deck.name, override: deck.titleDir))
                        .font(deck.isGroup ? .subheadline.weight(.bold) : .subheadline.weight(.semibold))
                        .lineLimit(1)
                        .contentDirection(deck.name, override: deck.titleDir)
                    Spacer(minLength: 4)
                    Text(deck.due > 0 ? phrase("\(deck.due) due", "\(deck.due) آماده") : phrase("Up to date", "به‌روز"))
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(deck.due > 0 ? prefs.accentColor : .secondary)
                }
                HStack(spacing: 8) {
                    Text(phrase("\(deck.total) cards • \(deck.learned) learned", "\(deck.total) کارت • \(deck.learned) مسلط"))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                    Spacer(minLength: 4)
                    GeometryReader { g in
                        ZStack(alignment: .leading) {
                            Capsule().fill(prefs.accentColor.opacity(0.14))
                            Capsule().fill(prefs.accentColor).frame(width: g.size.width * deck.mastery)
                        }
                    }
                    .frame(width: 48, height: 5)
                }
            }
            .contentShape(Rectangle())
            .onTapGesture { if deck.isGroup { toggleGroup(deck.id) } }

            if deck.due > 0 || !deck.isGroup {
                Button {
                    startReview(scope: deck.id, group: deck.isGroup, title: deck.name, titleDir: deck.titleDir, practice: deck.due == 0)
                } label: {
                    Text(deck.due > 0 ? phrase("Review", "مرور") : phrase("Practice", "تمرین"))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(deck.due > 0 ? .white : prefs.accentColor)
                        .padding(.horizontal, 11)
                        .padding(.vertical, 6)
                        .background(deck.due > 0 ? prefs.accentColor : prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                }
                .buttonStyle(.plain)
            }
        }
    }

}

struct FlashcardReviewModal: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss

    let title: String
    let titleDir: String?
    @State private var queue: [FlashcardItem]
    @State private var pos = 0
    @State private var done = 0
    @State private var shown = false
    @State private var rating = false
    @State private var cardStart = Date()
    @State private var addingTag = false
    @State private var tagDraft = ""
    let onOpenSource: (String) -> Void

    /// The card's tags as the library has them now (the queue holds copies from when the session started).
    private func liveTags(_ card: FlashcardItem) -> (own: [String], deck: [String]) {
        let live = library.flashcards.first { $0.id == card.id } ?? card
        let own = live.tags ?? []
        return (own, (live.deckTags ?? []).filter { !own.contains($0) })
    }

    private func setTag(_ card: FlashcardItem, _ name: String, on: Bool) {
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return }
        Task { try? await library.tagCard(id: card.id, name: clean, on: on) }
    }

    @ViewBuilder
    private func tagRow(_ card: FlashcardItem) -> some View {
        let tags = liveTags(card)
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(tags.own, id: \.self) { name in
                    Button { setTag(card, name, on: false) } label: {
                        HStack(spacing: 4) {
                            Text("#" + name).lineLimit(1)
                            Image(systemName: "xmark").font(.system(size: 9, weight: .bold))
                        }
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(prefs.accentColor)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 5)
                        .background(prefs.accentColor.opacity(0.12), in: Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(phrase("Remove tag \(name)", "حذف برچسب \(name)"))
                }
                ForEach(tags.deck, id: \.self) { name in
                    Text("#" + name)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Button {
                    tagDraft = ""
                    addingTag = true
                } label: {
                    Label(phrase("Tag", "برچسب"), systemImage: "plus")
                        .font(.caption.weight(.semibold))
                        .padding(.horizontal, 9)
                        .padding(.vertical, 5)
                        .overlay(Capsule().strokeBorder(Paper.border, style: StrokeStyle(lineWidth: 1, dash: [3])))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(phrase("Add a tag to this card", "افزودن برچسب به این کارت"))
            }
        }
    }

    init(title: String, titleDir: String? = nil, initialCards: [FlashcardItem], onOpenSource: @escaping (String) -> Void) {
        self.title = title
        self.titleDir = titleDir
        _queue = State(initialValue: initialCards)
        self.onOpenSource = onOpenSource
    }

    private var current: FlashcardItem? { pos < queue.count ? queue[pos] : nil }
    private var total: Int { done + max(0, queue.count - pos) }
    private var progress: Double { total > 0 ? Double(done) / Double(total) : 1 }

    private let gradeMeta: [(grade: Int, en: String, fa: String, color: Color)] = [
        (0, "Again", "دوباره", .red),
        (1, "Hard", "سخت", .orange),
        (2, "Good", "خوب", .green),
        (3, "Easy", "آسان", .blue),
    ]

    private func localizeInterval(_ raw: String) -> String {
        guard Persian.active else { return raw }
        if raw.hasSuffix("mo") { return raw.dropLast(2) + " ماه" }
        if raw.hasSuffix("d") { return raw.dropLast(1) + " روز" }
        if raw.hasSuffix("m") { return raw.dropLast(1) + " دقیقه" }
        return raw
    }

    var body: some View {
        VStack(spacing: 16) {
            HStack {
                DSCloseButton { dismiss() }

                Spacer()

                Text(WritingDirection.bidi(title, override: titleDir))
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(1)
                    .contentDirection(title, override: titleDir)

                Spacer()

                Text(current == nil ? phrase("Done", "پایان") : "\(done + 1)/\(total)")
                    .font(.caption.weight(.bold).monospacedDigit())
                    .foregroundStyle(prefs.accentColor)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
            }
            .padding(.horizontal, 18)
            .padding(.top, 8)

            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Paper.border)
                    Capsule()
                        .fill(prefs.accentColor)
                        .frame(width: geo.size.width * progress)
                        .animation(prefs.reduceMotion ? nil : .spring(response: 0.32, dampingFraction: 0.85), value: progress)
                }
            }
            .frame(height: 5)
            .padding(.horizontal, 18)

            if let card = current {
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        Button {
                            onOpenSource(card.pageId)
                        } label: {
                            HStack(spacing: 6) {
                                PageIconView(icon: prefs.showIcons ? card.pageIcon : nil, fallback: "doc.text", boxSize: 22, cornerRadius: max(4, prefs.smallRadius * 0.6))
                                Text(WritingDirection.bidi(card.deckTitle, override: card.pageTitleDir))
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                                    .contentDirection(card.deckTitle, override: card.pageTitleDir)
                                Image(systemName: "arrow.up.forward")
                                    .font(.caption2)
                                    .foregroundStyle(.tertiary)
                            }
                        }
                        .buttonStyle(.plain)

                        Text(WritingDirection.bidi(card.question, override: card.questionDir))
                            .font(.title2.bold())
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .contentDirection(card.question, override: card.questionDir)

                        tagRow(card)
                            .alert(phrase("Add a tag", "افزودن برچسب"), isPresented: $addingTag) {
                                TextField(phrase("Tag name", "نام برچسب"), text: $tagDraft)
                                Button(phrase("Add", "افزودن")) { setTag(card, tagDraft, on: true) }
                                Button(phrase("Cancel", "انصراف"), role: .cancel) {}
                            } message: {
                                Text(phrase("Group this card with others on the same topic.", "این کارت را با کارت‌های هم‌موضوع گروه کنید."))
                            }

                        if shown {
                            Divider()
                            let lines = card.answer.components(separatedBy: "\n")
                            VStack(alignment: .leading, spacing: 6) {
                                ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
                                    let lineDir = (card.answerDirs?.indices.contains(index) == true ? card.answerDirs?[index] : nil) ?? card.answerDir
                                    Text(WritingDirection.bidi(line, override: lineDir))
                                        .font(.body)
                                        .lineSpacing(5)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                        .contentDirection(line, override: lineDir)
                                }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .transition(prefs.reduceMotion ? .identity : .opacity.combined(with: .move(edge: .top)))
                        } else {
                            Spacer(minLength: 48)
                            HStack {
                                Spacer()
                                Label(phrase("Tap card or button to reveal answer", "برای نمایش پاسخ ضربه بزنید"), systemImage: "hand.tap")
                                    .font(.caption)
                                    .foregroundStyle(.tertiary)
                                Spacer()
                            }
                            .padding(.top, 24)
                        }
                    }
                    .padding(22)
                    .frame(maxWidth: .infinity, minHeight: 280, alignment: .topLeading)
                    .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.8))
                    .shadow(color: .black.opacity(0.05), radius: 14, y: 6)
                    .contentShape(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                    .onTapGesture {
                        guard !shown else { return }
                        UISelectionFeedbackGenerator().selectionChanged()
                        withAnimation(prefs.reduceMotion ? nil : .spring(response: 0.30, dampingFraction: 0.84)) {
                            shown = true
                        }
                    }
                    .padding(.horizontal, 18)
                }

                if !shown {
                    Button {
                        UISelectionFeedbackGenerator().selectionChanged()
                        withAnimation(prefs.reduceMotion ? nil : .spring(response: 0.30, dampingFraction: 0.84)) {
                            shown = true
                        }
                    } label: {
                        Text(phrase("Show answer", "نمایش پاسخ"))
                            .font(.headline)
                            .foregroundStyle(.white)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 15)
                            .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous))
                            .shadow(color: prefs.accentColor.opacity(0.28), radius: 10, y: 4)
                    }
                    .buttonStyle(.plain)
                    .padding(.horizontal, 18)
                    .padding(.bottom, 12)
                } else {
                    HStack(spacing: 8) {
                        ForEach(gradeMeta, id: \.grade) { g in
                            let label = phrase(g.en, g.fa)
                            let interval = card.intervals.indices.contains(g.grade) ? localizeInterval(card.intervals[g.grade]) : ""
                            Button {
                                guard !rating else { return }
                                rating = true
                                UIImpactFeedbackGenerator(style: g.grade == 0 ? .rigid : .light).impactOccurred()
                                let durationMs = Int(Date().timeIntervalSince(cardStart) * 1000)
                                Task {
                                    defer { rating = false }
                                    do {
                                        try await library.rateCard(card.id, grade: g.grade, durationMs: durationMs)
                                        if g.grade == 0 { queue.append(card) }
                                        pos += 1
                                        done += 1
                                        shown = false
                                        cardStart = Date()
                                    } catch {
                                        library.problem = error.localizedDescription
                                    }
                                }
                            } label: {
                                VStack(spacing: 3) {
                                    Text(label)
                                        .font(.caption.weight(.bold))
                                    Text(interval)
                                        .font(.caption2.monospacedDigit())
                                        .opacity(0.85)
                                }
                                .foregroundStyle(g.color)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 11)
                                .background(g.color.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(g.color.opacity(0.28), lineWidth: 0.7))
                            }
                            .buttonStyle(.plain)
                            .disabled(rating)
                        }
                    }
                    .padding(.horizontal, 18)
                    .padding(.bottom, 12)
                }
            } else {
                Spacer()
                VStack(spacing: 14) {
                    Image(systemName: "checkmark.seal.fill")
                        .font(.system(size: 54))
                        .foregroundStyle(prefs.accentColor)
                    Text(phrase("Session complete!", "آفرین! مرور به پایان رسید"))
                        .font(.title2.bold())
                    Text(phrase("You reviewed \(done) cards.", "\(done) کارت را در این نوبت مرور کردید."))
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                    Button {
                        dismiss()
                    } label: {
                        Text(phrase("Back to decks", "بازگشت به دسته‌ها"))
                            .font(.headline)
                            .foregroundStyle(.white)
                            .padding(.horizontal, 28)
                            .padding(.vertical, 13)
                            .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .padding(.top, 6)
                }
                .padding(24)
                Spacer()
            }
        }
        .background(Paper.backdrop.ignoresSafeArea())
        .onAppear { CardReminderScheduler.shared.isReviewing = true }
        .onDisappear { CardReminderScheduler.shared.isReviewing = false }
    }
}
