import SwiftUI

struct TaskReminderSheet: View {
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
                        Text(WritingDirection.bidi(task.text, override: task.dir))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .contentDirection(task.text, override: task.dir)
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
