import SwiftUI

struct TasksScreen: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    let onOpen: (String, Bool) -> Void

    enum StatusFilter: String, CaseIterable {
        case all, active, done
        var title: String {
            switch self {
            case .all: return phrase("All", "همه")
            case .active: return phrase("Active", "باز")
            case .done: return phrase("Done", "انجام‌شده")
            }
        }
    }

    enum SourceFilter: Equatable {
        case all, inbox, page(String)
    }

    @State private var source: SourceFilter = .all
    @State private var status: StatusFilter = .all
    @State private var draft = ""
    @State private var adding = false
    @State private var reminderTarget: TaskItem?
    @State private var actionTask: TaskItem?
    @State private var confirmDeleteTask: TaskItem?
    @State private var reminderDetent: PresentationDetent = .medium
    @FocusState private var draftFocused: Bool
    @StateObject private var reminderManager = TaskReminderManager.shared

    private struct SourcePage: Identifiable {
        let id, title, icon: String
        let openCount: Int
    }

    private var openTotalCount: Int {
        library.tasks.filter { !$0.checked }.count
    }

    private var inboxOpenCount: Int {
        library.tasks.filter { $0.isInbox && !$0.checked }.count
    }

    private var sourcePages: [SourcePage] {
        var order: [String] = []
        var meta: [String: (title: String, icon: String, open: Int)] = [:]
        for item in library.tasks where !item.isInbox {
            if meta[item.pageId] == nil {
                order.append(item.pageId)
                meta[item.pageId] = (item.pageTitle, item.pageIcon, item.checked ? 0 : 1)
            } else if !item.checked {
                meta[item.pageId]?.open += 1
            }
        }
        return order.compactMap { id in
            guard let info = meta[id] else { return nil }
            return SourcePage(id: id, title: info.title.isEmpty ? phrase("Untitled", "بدون عنوان") : info.title, icon: info.icon, openCount: info.open)
        }
    }

    private var scopedItems: [TaskItem] {
        library.tasks.filter { item in
            switch source {
            case .all: return true
            case .inbox: return item.isInbox
            case .page(let pageId): return item.pageId == pageId
            }
        }
    }

    private var filteredItems: [TaskItem] {
        let base = scopedItems.filter { item in
            switch status {
            case .all: return true
            case .active: return !item.checked
            case .done: return item.checked
            }
        }
        return base.sorted { lhs, rhs in
            if lhs.checked != rhs.checked { return !lhs.checked }
            return lhs.ordinal < rhs.ordinal
        }
    }

    private var doneCount: Int { scopedItems.filter(\.checked).count }
    private var scopedTotal: Int { scopedItems.count }
    private var progress: Double { scopedTotal > 0 ? Double(doneCount) / Double(scopedTotal) : 0 }

    private var targetPageId: String {
        if case .page(let id) = source { return id }
        return ""
    }

    private var addPlaceholder: String {
        switch source {
        case .page(let id):
            let name = sourcePages.first(where: { $0.id == id })?.title ?? phrase("this page", "این صفحه")
            return phrase("Add a task to \(name)…", "افزودن کار به \(name)…")
        case .all, .inbox:
            return phrase("Add a task to your inbox…", "افزودن کار جدید به صندوق کارها…")
        }
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 16) {
                header
                if scopedTotal > 0 { progressCard }
                if library.writable { quickAddBar }
                sourceChips
                statusPills
                taskList
            }
            .padding(.horizontal, 18)
            .padding(.top, 10)
            .padding(.bottom, 28)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Paper.backdrop.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $reminderTarget) { task in
            TaskReminderSheet(task: task, reminderManager: reminderManager, sheetDetent: $reminderDetent)
                .tint(prefs.accentColor)
                .preferredColorScheme(prefs.colorScheme)
                .presentationDetents([.medium, .large], selection: $reminderDetent)
                .presentationDragIndicator(.visible)
        }
        .onChange(of: reminderTarget?.id) { id in
            if id != nil { reminderDetent = .medium }
        }
        .sheet(item: $actionTask) { item in
            DSActionMenuSheet(
                title: item.text,
                subtitle: item.pageTitle.isEmpty ? nil : item.pageTitle,
                items: taskActionItems(item)
            )
            .tint(prefs.accentColor)
            .preferredColorScheme(prefs.colorScheme)
        }
        .sheet(item: $confirmDeleteTask) { item in
            DSConfirmSheet(
                title: phrase("Delete task?", "حذف کار؟"),
                message: phrase("“\(item.text)” will be removed from your inbox.", "«\(item.text)» از صندوق ورودی حذف می‌شود."),
                confirmLabel: phrase("Delete", "حذف"),
                destructive: true
            ) {
                UINotificationFeedbackGenerator().notificationOccurred(.warning)
                reminderManager.removeReminder(for: item.id)
                Task {
                    do { try await library.deleteTask(item) }
                    catch { library.problem = error.localizedDescription }
                }
            }
            .tint(prefs.accentColor)
            .preferredColorScheme(prefs.colorScheme)
        }
    }

    private func taskActionItems(_ item: TaskItem) -> [DSActionItem] {
        let canDelete = item.isInbox && library.writable
        var items: [DSActionItem] = []
        if !item.checked {
            items.append(DSActionItem(
                title: reminderManager.reminderDate(for: item.id) == nil
                    ? phrase("Set reminder", "تنظیم یادآور")
                    : phrase("Edit reminder", "ویرایش یادآور"),
                subtitle: phrase("Schedule a notification for this task", "زمان‌بندی اعلان برای این کار"),
                icon: "bell",
                destructive: false
            ) {
                reminderTarget = item
            })
        }
        if canDelete {
            items.append(DSActionItem(
                title: phrase("Delete", "حذف"),
                subtitle: phrase("Remove task from inbox", "حذف کار از صندوق ورودی"),
                icon: "trash",
                destructive: true
            ) {
                confirmDeleteTask = item
            })
        }
        return items
    }

    private var header: some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 3) {
                Text(phrase("Tasks", "کارها"))
                    .font(.largeTitle.bold())
                Text(openTotalCount == 0
                     ? phrase("All caught up across your pages", "همهٔ کارها در صفحه‌ها انجام شده‌اند")
                     : phrase("\(openTotalCount) open tasks across your workspace", "\(openTotalCount) کار باز در صفحه‌ها و صندوق کارها"))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            if case .page(let pageId) = source {
                Button {
                    onOpen(pageId, library.writable)
                } label: {
                    HStack(spacing: 4) {
                        Text(phrase("Open page", "باز کردن صفحه"))
                        Image(systemName: "arrow.up.forward")
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(prefs.accentColor)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var progressCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label(
                    phrase("\(doneCount) of \(scopedTotal) completed", "\(doneCount) از \(scopedTotal) انجام شده"),
                    systemImage: doneCount == scopedTotal ? "checkmark.seal.fill" : "checklist"
                )
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.primary)
                Spacer()
                Text("\(Int((progress * 100).rounded()))%")
                    .font(.subheadline.weight(.bold).monospacedDigit())
                    .foregroundStyle(prefs.accentColor)
            }

            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .fill(prefs.accentColor.opacity(0.14))
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .fill(prefs.accentColor)
                        .frame(width: max(progress > 0 ? 10 : 0, geo.size.width * progress))
                        .animation(prefs.reduceMotion ? nil : .spring(response: 0.35, dampingFraction: 0.85), value: progress)
                }
            }
            .frame(height: 8)
        }
        .padding(14)
        .background(
            LinearGradient(
                colors: [Paper.card, prefs.accentColor.opacity(0.06)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            ),
            in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous)
                .strokeBorder(prefs.accentColor.opacity(0.20), lineWidth: 0.8)
        )
    }

    private var quickAddBar: some View {
        HStack(spacing: 10) {
            Image(systemName: "plus.circle.fill")
                .font(.title3)
                .foregroundStyle(prefs.accentColor)
            TextField(addPlaceholder, text: $draft)
                .focused($draftFocused)
                .submitLabel(.return)
                .contentDirection(draft)
                .onSubmit { submitDraft() }
            if adding {
                ProgressView().controlSize(.small)
            } else if !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                Button { submitDraft() } label: {
                    Image(systemName: "arrow.up")
                        .font(.caption.bold())
                        .foregroundStyle(.white)
                        .frame(width: 28, height: 28)
                        .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(phrase("Add task", "افزودن کار"))
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
    }

    private var sourceChips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                sourceChip(
                    selected: source == .all,
                    title: phrase("All", "همه"),
                    icon: nil,
                    systemIcon: "checklist",
                    count: openTotalCount
                ) { source = .all }

                sourceChip(
                    selected: source == .inbox,
                    title: phrase("Inbox", "صندوق کارها"),
                    icon: nil,
                    systemIcon: "tray.fill",
                    count: inboxOpenCount
                ) { source = .inbox }

                ForEach(sourcePages) { p in
                    sourceChip(
                        selected: source == .page(p.id),
                        title: p.title,
                        icon: p.icon,
                        systemIcon: "doc.text",
                        count: p.openCount
                    ) { source = .page(p.id) }
                }
            }
        }
    }

    private func sourceChip(
        selected: Bool,
        title: String,
        icon: String?,
        systemIcon: String,
        count: Int,
        action: @escaping () -> Void
    ) -> some View {
        Button {
            UISelectionFeedbackGenerator().selectionChanged()
            source = .all
            action()
        } label: {
            HStack(spacing: 6) {
                if let icon, !icon.isEmpty {
                    PageIconView(icon: prefs.showIcons ? icon : nil, fallback: systemIcon, boxSize: 20, cornerRadius: max(4, prefs.smallRadius * 0.6))
                } else {
                    Image(systemName: systemIcon)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(selected ? .white : prefs.accentColor)
                }
                Text(title)
                    .font(.caption.weight(.semibold))
                    .lineLimit(1)
                if count > 0 {
                    Text("\(count)")
                        .font(.caption2.weight(.bold).monospacedDigit())
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(selected ? .white.opacity(0.24) : prefs.accentColor.opacity(0.14), in: RoundedRectangle(cornerRadius: max(4, prefs.smallRadius * 0.6), style: .continuous))
                }
            }
            .foregroundStyle(selected ? .white : .primary)
            .padding(.horizontal, 11)
            .padding(.vertical, 7)
            .background(selected ? prefs.accentColor : Paper.card, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous)
                    .strokeBorder(selected ? .clear : Paper.border, lineWidth: 0.7)
            )
        }
        .buttonStyle(.plain)
    }

    private var statusPills: some View {
        HStack(spacing: 6) {
            ForEach(StatusFilter.allCases, id: \.rawValue) { item in
                let active = status == item
                Button {
                    status = item
                } label: {
                    Text(item.title)
                        .font(.caption.weight(active ? .bold : .medium))
                        .foregroundStyle(active ? prefs.accentColor : .secondary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(active ? prefs.accentColor.opacity(0.14) : Paper.card, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous)
                                .strokeBorder(active ? prefs.accentColor.opacity(0.25) : Paper.border, lineWidth: 0.7)
                        )
                }
                .buttonStyle(.plain)
            }
            Spacer()
        }
    }

    @ViewBuilder
    private var taskList: some View {
        if filteredItems.isEmpty {
            VStack(spacing: 10) {
                Image(systemName: status == .done ? "checkmark.circle" : "checklist")
                    .font(.system(size: 34))
                    .foregroundStyle(prefs.accentColor.opacity(0.65))
                Text(emptyMessage)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 36)
            .padding(.horizontal, 20)
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
        } else {
            VStack(spacing: 0) {
                ForEach(Array(filteredItems.enumerated()), id: \.element.id) { index, item in
                    let canDelete = item.isInbox && library.writable
                    SwipeDeleteRow(
                        enabled: canDelete,
                        onDelete: {
                            reminderManager.removeReminder(for: item.id)
                            Task {
                                do { try await library.deleteTask(item) }
                                catch { library.problem = error.localizedDescription }
                            }
                        }
                    ) {
                        taskRow(item)
                    }
                    .simultaneousGesture(
                        LongPressGesture(minimumDuration: 0.4)
                            .onEnded { _ in
                                guard !item.checked || (item.isInbox && library.writable) else { return }
                                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                                actionTask = item
                            }
                    )
                    if index < filteredItems.count - 1 {
                        Divider().padding(.leading, 50)
                    }
                }
            }
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .clipShape(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
        }
    }

    private var emptyMessage: String {
        switch status {
        case .active: return phrase("No open tasks left here.", "هیچ کار بازی اینجا باقی نمانده است.")
        case .done: return phrase("No completed tasks yet.", "هنوز هیچ کاری انجام نشده است.")
        case .all: return phrase("Checklists from any page or tasks added above appear here.", "چک‌لیست‌های صفحه‌ها یا کارهایی که بالا اضافه کنید اینجا نمایش داده می‌شوند.")
        }
    }

    private func taskRow(_ item: TaskItem) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                let next = !item.checked
                if next { reminderManager.removeReminder(for: item.id) }
                Task {
                    do { try await library.toggleTask(item, checked: next) }
                    catch { library.problem = error.localizedDescription }
                }
            } label: {
                ZStack {
                    RoundedRectangle(cornerRadius: max(5, prefs.smallRadius * 0.65), style: .continuous)
                        .fill(item.checked ? prefs.accentColor : Color.clear)
                        .frame(width: 22, height: 22)
                        .overlay(
                            RoundedRectangle(cornerRadius: max(5, prefs.smallRadius * 0.65), style: .continuous)
                                .strokeBorder(item.checked ? prefs.accentColor : Color.secondary.opacity(0.45), lineWidth: 1.6)
                        )
                    if item.checked {
                        Image(systemName: "checkmark")
                            .font(.system(size: 11, weight: .bold))
                            .foregroundStyle(.white)
                    }
                }
                .frame(width: 30, height: 30)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(!library.writable)

            VStack(alignment: .leading, spacing: 5) {
                Text(item.text)
                    .font(.subheadline.weight(item.checked ? .regular : .medium))
                    .foregroundStyle(item.checked ? .secondary : .primary)
                    .strikethrough(item.checked, color: .secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentDirection(item.text)

                if source == .all {
                    Button {
                        onOpen(item.pageId, library.writable)
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: item.isInbox ? "tray" : "doc.text")
                                .font(.system(size: 10))
                            Text(item.sourceLabel)
                                .font(.caption2.weight(.medium))
                                .lineLimit(1)
                        }
                        .foregroundStyle(prefs.accentColor)
                        .padding(.horizontal, 7)
                        .padding(.vertical, 3)
                        .background(prefs.accentColor.opacity(0.10), in: RoundedRectangle(cornerRadius: max(4, prefs.smallRadius * 0.55), style: .continuous))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.top, 3)

            if !item.checked {
                let activeReminder = reminderManager.reminderDate(for: item.id)
                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    reminderTarget = item
                } label: {
                    if let activeReminder {
                        HStack(spacing: 4) {
                            Image(systemName: "bell.fill")
                                .font(.system(size: 10, weight: .semibold))
                            Text(shortReminderLabel(activeReminder))
                                .font(.caption2.weight(.semibold).monospacedDigit())
                        }
                        .foregroundStyle(prefs.accentColor)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 5)
                        .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                    } else {
                        Image(systemName: "bell")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(.secondary.opacity(0.75))
                            .frame(width: 28, height: 28)
                            .contentShape(Rectangle())
                    }
                }
                .buttonStyle(.plain)
                .accessibilityLabel(phrase("Set reminder", "تنظیم یادآور"))
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
    }

    private func shortReminderLabel(_ date: Date) -> String {
        let cal = Calendar.current
        let fmt = DateFormatter()
        fmt.locale = Locale(identifier: Persian.active ? "fa_IR" : "en_US")
        if Persian.active { fmt.calendar = Calendar(identifier: .persian) }
        if cal.isDateInToday(date) {
            fmt.dateFormat = "HH:mm"
        } else {
            fmt.dateFormat = Persian.active ? "d MMM HH:mm" : "MMM d, HH:mm"
        }
        return fmt.string(from: date)
    }

    private func submitDraft() {
        let trimmed = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !adding, library.writable else { return }
        adding = true
        draft = ""
        draftFocused = true
        let pageId = targetPageId
        Task {
            defer {
                adding = false
                draftFocused = true
            }
            do {
                try await library.addTask(trimmed, pageId: pageId)
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
            } catch {
                draft = trimmed
                library.problem = error.localizedDescription
            }
        }
    }
}

private struct TaskReminderSheet: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    let task: TaskItem
    @ObservedObject var reminderManager: TaskReminderManager
    @Binding var sheetDetent: PresentationDetent

    @State private var customDate: Date
    @State private var showCalendar = false
    @State private var showTimeWheel = false
    @State private var busy = false
    @State private var denied = false

    init(task: TaskItem, reminderManager: TaskReminderManager, sheetDetent: Binding<PresentationDetent>) {
        self.task = task
        self.reminderManager = reminderManager
        self._sheetDetent = sheetDetent
        let existing = reminderManager.reminderDate(for: task.id)
        let defaultDate = existing ?? Date().addingTimeInterval(3600)
        _customDate = State(initialValue: max(Date().addingTimeInterval(60), defaultDate))
    }

    private var hasExisting: Bool { reminderManager.reminderDate(for: task.id) != nil }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack(spacing: 12) {
                    Image(systemName: "bell.badge.fill")
                        .font(.headline)
                        .foregroundStyle(prefs.accentColor)
                        .frame(width: 38, height: 38)
                        .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))

                    VStack(alignment: .leading, spacing: 2) {
                        Text(phrase("Task reminder", "یادآور کار"))
                            .font(.headline)
                        Text(task.text)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .contentDirection(task.text)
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

                if denied {
                    Button {
                        if let url = URL(string: UIApplication.openSettingsURLString) {
                            UIApplication.shared.open(url)
                        }
                    } label: {
                        HStack(spacing: 8) {
                            Image(systemName: "exclamationmark.triangle.fill")
                                .foregroundStyle(.orange)
                            Text(phrase("Notifications are disabled. Allow them in iOS Settings.", "اعلان‌ها غیرفعال است. در تنظیمات آیفون اجازه دهید."))
                                .font(.caption)
                                .foregroundStyle(.primary)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .padding(12)
                        .background(Color.orange.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                    }
                    .buttonStyle(.plain)
                }

                VStack(alignment: .leading, spacing: 8) {
                    Text(phrase("Quick presets", "زمان‌های آماده"))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 4)

                    HStack(spacing: 8) {
                        presetButton(phrase("In 15m", "۱۵ دقیقه"), date: Date().addingTimeInterval(15 * 60))
                        presetButton(phrase("In 1h", "۱ ساعت"), date: Date().addingTimeInterval(60 * 60))
                        if let tonight = tonightDate() {
                            presetButton(phrase("Tonight", "امشب ۲۰:۰۰"), date: tonight)
                        }
                        presetButton(phrase("Tomorrow", "فردا ۹ صبح"), date: tomorrowMorning())
                    }
                }

                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Label(phrase("Date", "تاریخ"), systemImage: "calendar")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.secondary)
                            Spacer()
                            Text(formattedDate(customDate))
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(prefs.accentColor)
                        }

                        HStack(spacing: 6) {
                            dayChip(phrase("Today", "امروز"), offsetDays: 0)
                            dayChip(phrase("Tomorrow", "فردا"), offsetDays: 1)
                            dayChip(phrase("+2d", "پس‌فردا"), offsetDays: 2)
                            dayChip(phrase("+7d", "۷ روز بعد"), offsetDays: 7)

                            Button {
                                UISelectionFeedbackGenerator().selectionChanged()
                                withAnimation(prefs.reduceMotion ? nil : .spring(response: 0.28, dampingFraction: 0.86)) {
                                    showCalendar.toggle()
                                    if showCalendar {
                                        showTimeWheel = false
                                        sheetDetent = .large
                                    } else {
                                        sheetDetent = .medium
                                    }
                                }
                            } label: {
                                Image(systemName: "calendar")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(showCalendar ? .white : prefs.accentColor)
                                    .frame(width: 36, height: 32)
                                    .background(
                                        showCalendar ? prefs.accentColor : prefs.accentColor.opacity(0.12),
                                        in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous)
                                    )
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(phrase("Calendar", "تقویم"))
                        }

                        if showCalendar {
                            DatePicker("", selection: $customDate, in: Date()..., displayedComponents: .date)
                                .datePickerStyle(.graphical)
                                .labelsHidden()
                                .tint(prefs.accentColor)
                                .padding(8)
                                .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        }
                    }

                    Divider()

                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Label(phrase("Time", "ساعت"), systemImage: "clock")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.secondary)
                            Spacer()
                            HStack(spacing: 6) {
                                Button {
                                    shiftMinutes(-15)
                                } label: {
                                    Image(systemName: "minus")
                                        .font(.caption2.weight(.bold))
                                        .foregroundStyle(.secondary)
                                        .frame(width: 28, height: 28)
                                        .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: max(5, prefs.smallRadius * 0.7), style: .continuous))
                                }
                                .buttonStyle(.plain)

                                Button {
                                    UISelectionFeedbackGenerator().selectionChanged()
                                    withAnimation(prefs.reduceMotion ? nil : .spring(response: 0.28, dampingFraction: 0.86)) {
                                        showTimeWheel.toggle()
                                        if showTimeWheel {
                                            showCalendar = false
                                            sheetDetent = .large
                                        } else {
                                            sheetDetent = .medium
                                        }
                                    }
                                } label: {
                                    Text(formattedTime(customDate))
                                        .font(.subheadline.weight(.bold).monospacedDigit())
                                        .foregroundStyle(prefs.accentColor)
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 6)
                                        .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                                }
                                .buttonStyle(.plain)

                                Button {
                                    shiftMinutes(15)
                                } label: {
                                    Image(systemName: "plus")
                                        .font(.caption2.weight(.bold))
                                        .foregroundStyle(.secondary)
                                        .frame(width: 28, height: 28)
                                        .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: max(5, prefs.smallRadius * 0.7), style: .continuous))
                                }
                                .buttonStyle(.plain)
                            }
                        }

                        if showTimeWheel {
                            DatePicker("", selection: $customDate, in: Date()..., displayedComponents: .hourAndMinute)
                                .datePickerStyle(.wheel)
                                .labelsHidden()
                                .frame(maxWidth: .infinity)
                                .frame(height: 120)
                                .clipped()
                                .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        }
                    }

                    HStack(spacing: 10) {
                        if hasExisting {
                            Button(role: .destructive) {
                                reminderManager.removeReminder(for: task.id)
                                dismiss()
                            } label: {
                                Text(phrase("Remove", "حذف"))
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(.red)
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 11)
                                    .background(Color.red.opacity(0.10), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                            }
                            .buttonStyle(.plain)
                        }

                        Button {
                            schedule(at: customDate)
                        } label: {
                            HStack(spacing: 6) {
                                if busy { ProgressView().tint(.white) }
                                Text(phrase("Set reminder", "تنظیم یادآور"))
                                    .font(.subheadline.weight(.semibold))
                            }
                            .foregroundStyle(.white)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 11)
                            .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .disabled(busy)
                    }
                    .padding(.top, 2)
                }
                .padding(14)
                .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
            }
            .padding(.horizontal, 20)
            .padding(.top, 20)
            .padding(.bottom, 24)
        }
        .background(Paper.backdrop.ignoresSafeArea())
    }

    private func dayChip(_ title: String, offsetDays: Int) -> some View {
        let cal = Calendar.current
        let targetDay = cal.date(byAdding: .day, value: offsetDays, to: cal.startOfDay(for: Date())) ?? Date()
        let active = cal.isDate(customDate, inSameDayAs: targetDay)
        return Button {
            UISelectionFeedbackGenerator().selectionChanged()
            let timeComps = cal.dateComponents([.hour, .minute], from: customDate)
            var merged = cal.dateComponents([.year, .month, .day], from: targetDay)
            merged.hour = timeComps.hour
            merged.minute = timeComps.minute
            if let next = cal.date(from: merged) {
                customDate = max(Date().addingTimeInterval(60), next)
            }
        } label: {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(active ? .white : .secondary)
                .lineLimit(1)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 8)
                .padding(.horizontal, 6)
                .background(active ? prefs.accentColor : Paper.backdrop, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(active ? Color.clear : Paper.border, lineWidth: 0.6))
        }
        .buttonStyle(.plain)
    }

    private func shiftMinutes(_ delta: Int) {
        UISelectionFeedbackGenerator().selectionChanged()
        let next = customDate.addingTimeInterval(TimeInterval(delta * 60))
        customDate = max(Date().addingTimeInterval(60), next)
    }

    private func formattedDate(_ date: Date) -> String {
        let fmt = DateFormatter()
        fmt.locale = Locale(identifier: Persian.active ? "fa_IR" : "en_US")
        if Persian.active { fmt.calendar = Calendar(identifier: .persian) }
        fmt.dateFormat = Persian.active ? "EEEE d MMMM" : "EEE, MMM d"
        return fmt.string(from: date)
    }

    private func formattedTime(_ date: Date) -> String {
        let fmt = DateFormatter()
        fmt.locale = Locale(identifier: Persian.active ? "fa_IR" : "en_US")
        fmt.dateFormat = "HH:mm"
        return fmt.string(from: date)
    }

    private func presetButton(_ title: String, date: Date) -> some View {
        Button {
            schedule(at: date)
        } label: {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(prefs.accentColor)
                .lineLimit(1)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 9)
                .padding(.horizontal, 6)
                .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
        }
        .buttonStyle(.plain)
        .disabled(busy)
    }

    private func schedule(at date: Date) {
        guard !busy else { return }
        busy = true
        Task { @MainActor in
            defer { busy = false }
            let ok = await reminderManager.setReminder(for: task, at: date)
            if ok {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                dismiss()
            } else {
                denied = true
            }
        }
    }

    private func tonightDate() -> Date? {
        let cal = Calendar.current
        var comps = cal.dateComponents([.year, .month, .day], from: Date())
        comps.hour = 20
        comps.minute = 0
        guard let d = cal.date(from: comps), d > Date().addingTimeInterval(5 * 60) else { return nil }
        return d
    }

    private func tomorrowMorning() -> Date {
        let cal = Calendar.current
        let tomorrow = cal.date(byAdding: .day, value: 1, to: Date()) ?? Date().addingTimeInterval(86400)
        var comps = cal.dateComponents([.year, .month, .day], from: tomorrow)
        comps.hour = 9
        comps.minute = 0
        return cal.date(from: comps) ?? tomorrow
    }
}
