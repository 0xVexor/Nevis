import WidgetKit
import SwiftUI
import AppIntents

private var isFa: Bool { Locale.preferredLanguages.first?.hasPrefix("fa") == true }
private func wText(_ en: String, _ fa: String) -> String { isFa ? fa : en }

@available(iOS 17.0, *)
struct ToggleFlashcardAnswerIntent: AppIntent {
    static var title: LocalizedStringResource = "Show or Hide Answer"

    func perform() async throws -> some IntentResult {
        if var snap = WidgetSnapshot.load() {
            snap.showingAnswer.toggle()
            snap.save()
        }
        return .result()
    }
}

@available(iOS 17.0, *)
struct NextFlashcardIntent: AppIntent {
    static var title: LocalizedStringResource = "Next Flashcard"

    func perform() async throws -> some IntentResult {
        if var snap = WidgetSnapshot.load(), !snap.cards.isEmpty {
            snap.cardIndex = (snap.cardIndex + 1) % snap.cards.count
            snap.showingAnswer = false
            snap.save()
        }
        return .result()
    }
}

@available(iOS 17.0, *)
struct ToggleWidgetTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "Complete Task"
    @Parameter(title: "Task ID")
    var taskId: String

    init() { self.taskId = "" }
    init(taskId: String) { self.taskId = taskId }

    func perform() async throws -> some IntentResult {
        if var snap = WidgetSnapshot.load() {
            snap.openTasks.removeAll { $0.id == taskId }
            snap.openTasksCount = max(0, snap.openTasksCount - 1)
            snap.doneTasksCount += 1
            if !snap.pendingToggledTaskIds.contains(taskId) {
                snap.pendingToggledTaskIds.append(taskId)
            }
            snap.save()
        }
        return .result()
    }
}

struct NevisEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot
}

struct NevisProvider: TimelineProvider {
    func placeholder(in context: Context) -> NevisEntry {
        NevisEntry(date: Date(), snapshot: .empty)
    }

    func getSnapshot(in context: Context, completion: @escaping (NevisEntry) -> Void) {
        completion(NevisEntry(date: Date(), snapshot: WidgetSnapshot.load() ?? .empty))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<NevisEntry>) -> Void) {
        let snap = WidgetSnapshot.load() ?? .empty
        let next = Calendar.current.date(byAdding: .minute, value: 30, to: Date()) ?? Date().addingTimeInterval(1800)
        completion(Timeline(entries: [NevisEntry(date: Date(), snapshot: snap)], policy: .after(next)))
    }
}

private extension View {
    @ViewBuilder
    func nevisWidgetBackground(_ color: Color = Color(.systemBackground)) -> some View {
        if #available(iOS 17.0, *) {
            containerBackground(for: .widget) { color }
        } else {
            background(color)
        }
    }
}

// MARK: - 1. Quick Note & Recent Pages Widget
struct QuickNoteWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: NevisEntry

    var body: some View {
        let snap = entry.snapshot
        let accent = snap.accentColor

        Group {
            if family == .systemSmall {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Image(systemName: "pencil.and.outline")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(accent)
                            .frame(width: 32, height: 32)
                            .background(accent.opacity(0.14), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                        Spacer()
                        Text("\(snap.totalPages)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                            .monospacedDigit()
                    }
                    Spacer(minLength: 0)
                    Text(wText("Quick Note", "یادداشت سریع"))
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(.primary)
                    Text(snap.recentNotes.first?.title ?? wText("Tap to start writing", "برای نوشتن لمس کنید"))
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                .padding(14)
                .widgetURL(URL(string: "nevis://new-note"))
            } else {
                HStack(spacing: 14) {
                    Link(destination: URL(string: "nevis://new-note")!) {
                        VStack(alignment: .leading, spacing: 8) {
                            Image(systemName: "square.and.pencil")
                                .font(.system(size: 18, weight: .semibold))
                                .foregroundStyle(.white)
                                .frame(width: 36, height: 36)
                                .background(accent, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            Spacer(minLength: 0)
                            Text(wText("Quick Note", "یادداشت سریع"))
                                .font(.subheadline.weight(.bold))
                                .foregroundStyle(.primary)
                            Text(snap.spaceName ?? "Nevis")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                        }
                        .frame(width: 112, alignment: .leading)
                        .padding(12)
                        .background(accent.opacity(0.10), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }

                    VStack(alignment: .leading, spacing: 7) {
                        Text(wText("Recent", "صفحه‌های اخیر"))
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.secondary)
                        if snap.recentNotes.isEmpty {
                            Text(wText("Open Nevis to sync pages", "برای نمایش، برنامه را باز کنید"))
                                .font(.caption)
                                .foregroundStyle(.tertiary)
                            Spacer(minLength: 0)
                        } else {
                            ForEach(snap.recentNotes.prefix(3)) { note in
                                Link(destination: URL(string: "nevis://open?id=\(note.id)")!) {
                                    HStack(spacing: 6) {
                                        Circle()
                                            .fill(accent.opacity(0.6))
                                            .frame(width: 5, height: 5)
                                        Text(note.title)
                                            .font(.caption.weight(.medium))
                                            .foregroundStyle(.primary)
                                            .lineLimit(1)
                                        Spacer(minLength: 0)
                                    }
                                    .padding(.vertical, 3)
                                }
                            }
                            Spacer(minLength: 0)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(14)
            }
        }
        .nevisWidgetBackground()
        .environment(\.layoutDirection, isFa ? .rightToLeft : .leftToRight)
    }
}

struct NevisQuickNoteWidget: Widget {
    let kind = "NevisQuickNoteWidget"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: NevisProvider()) { entry in
            QuickNoteWidgetView(entry: entry)
        }
        .configurationDisplayName(wText("Quick Note", "یادداشت سریع"))
        .description(wText("Start a new note or jump into recent pages.", "شروع یادداشت جدید یا دسترسی سریع به صفحات اخیر."))
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

// MARK: - 2. Tasks Interactive Widget
struct TasksWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: NevisEntry

    var body: some View {
        let snap = entry.snapshot
        let accent = snap.accentColor
        let total = max(1, snap.openTasksCount + snap.doneTasksCount)
        let progress = Double(snap.doneTasksCount) / Double(total)

        Group {
            if family == .systemSmall {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        ZStack {
                            Circle().stroke(Color.secondary.opacity(0.2), lineWidth: 4)
                            Circle().trim(from: 0, to: progress)
                                .stroke(accent, style: StrokeStyle(lineWidth: 4, lineCap: .round))
                                .rotationEffect(.degrees(-90))
                            Text("\(snap.openTasksCount)")
                                .font(.caption2.bold())
                                .monospacedDigit()
                        }
                        .frame(width: 30, height: 30)
                        Spacer()
                        Image(systemName: "checklist")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(accent)
                    }

                    Spacer(minLength: 0)
                    Text(wText("Tasks", "کارها"))
                        .font(.subheadline.weight(.bold))
                    Text(snap.openTasks.first?.text ?? wText("All caught up!", "همهٔ کارها انجام شده!"))
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
                .padding(14)
            } else {
                HStack(spacing: 14) {
                    Link(destination: URL(string: "nevis://tasks")!) {
                        VStack(alignment: .leading, spacing: 8) {
                            ZStack {
                                Circle().stroke(Color.secondary.opacity(0.2), lineWidth: 5)
                                Circle().trim(from: 0, to: progress)
                                    .stroke(accent, style: StrokeStyle(lineWidth: 5, lineCap: .round))
                                    .rotationEffect(.degrees(-90))
                                Text("\(snap.openTasksCount)")
                                    .font(.headline.bold())
                                    .monospacedDigit()
                            }
                            .frame(width: 48, height: 48)
                            Spacer(minLength: 0)
                            Text(wText("Open tasks", "کارهای باز"))
                                .font(.caption.weight(.bold))
                                .foregroundStyle(.primary)
                            Text(wText("\(snap.doneTasksCount) done", "\(snap.doneTasksCount) انجام‌شده"))
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        .frame(width: 84, alignment: .leading)
                    }

                    VStack(alignment: .leading, spacing: 5) {
                        if snap.openTasks.isEmpty {
                            Text(wText("All caught up!", "همهٔ کارها انجام شده‌اند ✓"))
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        } else {
                            ForEach(snap.openTasks.prefix(4)) { task in
                                HStack(spacing: 7) {
                                    if #available(iOS 17.0, *) {
                                        Button(intent: ToggleWidgetTaskIntent(taskId: task.id)) {
                                            Image(systemName: "circle")
                                                .font(.system(size: 13, weight: .semibold))
                                                .foregroundStyle(accent)
                                        }
                                        .buttonStyle(.plain)
                                    } else {
                                        Image(systemName: "circle")
                                            .font(.system(size: 11, weight: .semibold))
                                            .foregroundStyle(accent)
                                    }
                                    Link(destination: URL(string: "nevis://open?id=\(task.pageId)")!) {
                                        HStack {
                                            Text(task.text)
                                                .font(.caption.weight(.medium))
                                                .foregroundStyle(.primary)
                                                .lineLimit(1)
                                            Spacer(minLength: 0)
                                        }
                                    }
                                }
                                .padding(.vertical, 2)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(14)
            }
        }
        .widgetURL(URL(string: "nevis://tasks"))
        .nevisWidgetBackground()
        .environment(\.layoutDirection, isFa ? .rightToLeft : .leftToRight)
    }
}

struct NevisTasksWidget: Widget {
    let kind = "NevisTasksWidget"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: NevisProvider()) { entry in
            TasksWidgetView(entry: entry)
        }
        .configurationDisplayName(wText("Tasks", "کارها و چک‌لیست"))
        .description(wText("Check off open checklist items directly from Home Screen.", "تیک زدن و پیگیری کارهای باز از ویجت."))
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

// MARK: - 3. Flashcards Interactive Widget
struct FlashcardsWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: NevisEntry

    var body: some View {
        let snap = entry.snapshot
        let accent = snap.accentColor
        let card = snap.currentCard
        let cardLink = URL(string: card.map { "nevis://flashcards?cardId=\($0.id)" } ?? "nevis://flashcards")!

        Group {
            if family == .systemSmall {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text(snap.dueCardsCount > 0
                             ? wText("\(snap.dueCardsCount) due", "\(snap.dueCardsCount) مرور")
                             : wText("Caught up", "تکمیل"))
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(snap.dueCardsCount > 0 ? accent : .green)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background((snap.dueCardsCount > 0 ? accent : .green).opacity(0.14), in: Capsule())
                        Spacer()
                        Image(systemName: "rectangle.on.rectangle.angled")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                    }

                    Spacer(minLength: 0)
                    Text((snap.showingAnswer ? card?.answer : card?.question) ?? wText("No flashcards yet.", "هنوز فلش‌کارتی نیست."))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(snap.showingAnswer ? accent : .primary)
                        .lineLimit(3)
                }
                .padding(14)
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 6) {
                        Text(card?.deckTitle ?? wText("Flashcards", "فلش‌کارت‌ها"))
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(accent)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(accent.opacity(0.12), in: Capsule())
                        if snap.showingAnswer {
                            Text(wText("Answer", "پاسخ"))
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(.green)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 2)
                                .background(Color.green.opacity(0.14), in: Capsule())
                        }
                        Spacer()
                        Text(snap.dueCardsCount > 0
                             ? wText("\(snap.dueCardsCount) due", "\(snap.dueCardsCount) در انتظار")
                             : "\(snap.totalCardsCount) " + wText("cards", "کارت"))
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.secondary)
                    }

                    Text((snap.showingAnswer ? card?.answer : card?.question) ?? wText("Add toggle blocks in notes to study.", "در یادداشت‌ها بلوک بازشو بسازید."))
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(snap.showingAnswer ? accent : .primary)
                        .lineLimit(2)

                    Spacer(minLength: 0)

                    HStack(spacing: 8) {
                        if #available(iOS 17.0, *), card != nil {
                            Button(intent: ToggleFlashcardAnswerIntent()) {
                                Label(
                                    snap.showingAnswer ? wText("Question", "سؤال") : wText("Show answer", "نمایش جواب"),
                                    systemImage: snap.showingAnswer ? "eye.slash" : "eye"
                                )
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(accent)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(accent.opacity(0.14), in: Capsule())
                            }
                            .buttonStyle(.plain)

                            if snap.cards.count > 1 {
                                Button(intent: NextFlashcardIntent()) {
                                    Image(systemName: "arrow.forward")
                                        .font(.caption2.weight(.bold))
                                        .foregroundStyle(.secondary)
                                        .padding(6)
                                        .background(Color.secondary.opacity(0.14), in: Circle())
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        Spacer()
                        Link(destination: cardLink) {
                            Text(wText("Review", "مرور کامل"))
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(.secondary)
                        }
                    }
                }
                .padding(14)
            }
        }
        .widgetURL(cardLink)
        .nevisWidgetBackground()
        .environment(\.layoutDirection, isFa ? .rightToLeft : .leftToRight)
    }
}

struct NevisFlashcardsWidget: Widget {
    let kind = "NevisFlashcardsWidget"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: NevisProvider()) { entry in
            FlashcardsWidgetView(entry: entry)
        }
        .configurationDisplayName(wText("Flashcards", "فلش‌کارت‌ها"))
        .description(wText("Reveal answers and flip through flashcards on your Home Screen.", "مشاهدهٔ سؤال و جواب فلش‌کارت‌ها مستقیم روی ویجت."))
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

// MARK: - 4. Daily Desk & Lock Screen Widget
struct DeskWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: NevisEntry

    var body: some View {
        let snap = entry.snapshot
        let accent = snap.accentColor

        Group {
            switch family {
            case .accessoryCircular:
                ZStack {
                    if #available(iOS 16.0, *) { AccessoryWidgetBackground() }
                    VStack(spacing: 1) {
                        Text("\(snap.dueCardsCount)")
                            .font(.headline.bold())
                            .monospacedDigit()
                        Image(systemName: "rectangle.on.rectangle.angled")
                            .font(.caption2)
                    }
                }
                .widgetURL(URL(string: "nevis://flashcards"))
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 4) {
                        Image(systemName: "sparkles").font(.caption2)
                        Text("Nevis").font(.caption2.weight(.bold))
                    }
                    Text(wText("\(snap.openTasksCount) tasks · \(snap.dueCardsCount) due", "\(snap.openTasksCount) کار · \(snap.dueCardsCount) کارت"))
                        .font(.caption)
                        .lineLimit(1)
                    if let q = snap.currentCard?.question ?? snap.openTasks.first?.text {
                        Text(q).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
                .widgetURL(URL(string: "nevis://flashcards"))
            default:
                let maxBar = max(1, snap.activeDays14.max() ?? 1)
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        HStack(spacing: 6) {
                            Image(systemName: "chart.bar.fill").font(.caption).foregroundStyle(accent)
                            Text(wText("Daily Desk", "میز روزانه")).font(.subheadline.weight(.bold))
                        }
                        Spacer()
                        Link(destination: URL(string: "nevis://new-note")!) {
                            Label(wText("New", "جدید"), systemImage: "plus")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(accent)
                                .padding(.horizontal, 9)
                                .padding(.vertical, 4)
                                .background(accent.opacity(0.14), in: Capsule())
                        }
                    }

                    HStack(alignment: .bottom, spacing: 4) {
                        ForEach(Array(snap.activeDays14.enumerated()), id: \.offset) { idx, c in
                            let frac = c == 0 ? 0.16 : max(0.28, CGFloat(c) / CGFloat(maxBar))
                            RoundedRectangle(cornerRadius: 3, style: .continuous)
                                .fill(c > 0 ? accent.opacity(idx == 13 ? 1.0 : 0.42 + 0.48 * frac) : Color.secondary.opacity(0.20))
                                .frame(maxWidth: .infinity)
                                .frame(height: 28 * frac)
                        }
                    }
                    .frame(height: 30, alignment: .bottom)

                    HStack(spacing: 12) {
                        Link(destination: URL(string: "nevis://tasks")!) {
                            Label(wText("\(snap.openTasksCount) tasks", "\(snap.openTasksCount) کار"), systemImage: "checklist")
                                .font(.caption2.weight(.medium)).foregroundStyle(.secondary)
                        }
                        Link(destination: URL(string: "nevis://flashcards")!) {
                            Label(wText("\(snap.dueCardsCount) due", "\(snap.dueCardsCount) فلش‌کارت"), systemImage: "rectangle.on.rectangle.angled")
                                .font(.caption2.weight(.medium)).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Text("\(snap.totalPages) " + wText("pages", "صفحه"))
                            .font(.caption2).foregroundStyle(.tertiary)
                    }
                }
                .padding(14)
            }
        }
        .nevisWidgetBackground()
        .environment(\.layoutDirection, isFa ? .rightToLeft : .leftToRight)
    }
}

struct NevisDeskWidget: Widget {
    let kind = "NevisDeskWidget"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: NevisProvider()) { entry in
            DeskWidgetView(entry: entry)
        }
        .configurationDisplayName(wText("Daily Desk", "میز روزانه نویس"))
        .description(wText("Activity chart, open tasks, due flashcards, and quick capture.", "نمودار فعالیت، کارها، فلش‌کارت‌ها و یادداشت سریع."))
        .supportedFamilies([.systemMedium, .accessoryCircular, .accessoryRectangular])
    }
}

@main
struct NevisWidgetBundle: WidgetBundle {
    var body: some Widget {
        NevisQuickNoteWidget()
        NevisTasksWidget()
        NevisFlashcardsWidget()
        NevisDeskWidget()
    }
}
