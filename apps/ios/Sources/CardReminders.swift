import Foundation
import SwiftUI
import UserNotifications

@MainActor
final class CardReminderScheduler: NSObject, ObservableObject, UNUserNotificationCenterDelegate {
    static let shared = CardReminderScheduler()

    @Published var openFlashcardsRequested = false
    @Published var openTasksRequested = false
    @Published var requestedCardId: String?
    @Published private(set) var authorizationStatus: UNAuthorizationStatus = .notDetermined
    var isReviewing = false

    private let center = UNUserNotificationCenter.current()
    private let prefix = "nevis.card."
    private let promptKey = "nevis.cardReminders.prompted"

    private override init() {
        super.init()
        center.delegate = self
        Task { await refreshStatus() }
    }

    func refreshStatus() async {
        let settings = await center.notificationSettings()
        authorizationStatus = settings.authorizationStatus
    }

    func requestPermissionIfNeeded(force: Bool = false) async -> Bool {
        await refreshStatus()
        switch authorizationStatus {
        case .authorized, .provisional, .ephemeral:
            return true
        case .denied:
            return false
        case .notDetermined:
            if !force && UserDefaults.standard.bool(forKey: promptKey) { return false }
            UserDefaults.standard.set(true, forKey: promptKey)
            let granted = (try? await center.requestAuthorization(options: [.alert, .sound])) ?? false
            await refreshStatus()
            return granted
        @unknown default:
            return false
        }
    }

    func reschedule(cards: [FlashcardItem], enabled: Bool) {
        Task {
            let pending = await center.pendingNotificationRequests()
            let existingIds = pending.map(\.identifier).filter { $0.hasPrefix(prefix) }
            if !existingIds.isEmpty {
                center.removePendingNotificationRequests(withIdentifiers: existingIds)
            }
            guard enabled, !cards.isEmpty else { return }

            await refreshStatus()
            guard authorizationStatus == .authorized || authorizationStatus == .provisional || authorizationStatus == .ephemeral else { return }

            let nowMs = Date().timeIntervalSince1970 * 1000
            let futureCards = cards
                .filter { $0.dueAt > nowMs + 10_000 }
                .sorted { $0.dueAt < $1.dueAt }

            // Cluster future cards due within 5-minute windows to avoid notification bursts.
            var clusters: [(fireMs: Double, items: [FlashcardItem])] = []
            let windowMs: Double = 5 * 60 * 1000
            for card in futureCards {
                if let last = clusters.last, card.dueAt - last.fireMs <= windowMs {
                    clusters[clusters.count - 1].items.append(card)
                } else {
                    clusters.append((card.dueAt, [card]))
                }
            }

            for (index, cluster) in clusters.prefix(24).enumerated() {
                let fireDate = Date(timeIntervalSince1970: cluster.fireMs / 1000)
                let content = makeContent(for: cluster.items)
                let comps = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: fireDate)
                let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: false)
                let req = UNNotificationRequest(identifier: "\(prefix)due.\(index)", content: content, trigger: trigger)
                try? await center.add(req)
            }

            // If cards are already due and nothing fires before tomorrow morning, schedule one gentle 09:00 AM digest.
            let overdue = cards.filter(\.due)
            if !overdue.isEmpty {
                let tomorrowMorning = nextMorningDate(after: Date())
                let hasEarlierCluster = clusters.first.map { Date(timeIntervalSince1970: $0.fireMs / 1000) <= tomorrowMorning } ?? false
                if !hasEarlierCluster {
                    let content = makeContent(for: overdue)
                    let comps = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: tomorrowMorning)
                    let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: false)
                    let req = UNNotificationRequest(identifier: "\(prefix)digest", content: content, trigger: trigger)
                    try? await center.add(req)
                }
            }
        }
    }

    private func nextMorningDate(after now: Date) -> Date {
        let cal = Calendar.current
        let todayNine = cal.date(bySettingHour: 9, minute: 0, second: 0, of: now) ?? now
        if todayNine > now.addingTimeInterval(300) { return todayNine }
        return cal.date(byAdding: .day, value: 1, to: todayNine) ?? now.addingTimeInterval(12 * 3600)
    }

    private func makeContent(for items: [FlashcardItem]) -> UNMutableNotificationContent {
        let content = UNMutableNotificationContent()
        content.sound = .default
        if let primary = items.first {
            content.userInfo = ["target": "flashcards", "cardId": primary.id, "pageId": primary.pageId]
            content.title = primary.deckTitle
            content.body = primary.question
            if items.count > 1 {
                content.subtitle = phrase("+\(items.count - 1) more cards due", "+\(items.count - 1) کارت دیگر آمادهٔ مرور")
            } else {
                content.subtitle = phrase("Time to review", "وقت مرور فلش‌کارت")
            }
        } else {
            content.userInfo = ["target": "flashcards"]
            content.title = phrase("Flashcards", "فلش‌کارت‌ها")
            content.body = phrase("Time to review your cards", "وقت مرور کارت‌های شماست")
        }
        return content
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        let isCard = notification.request.identifier.hasPrefix("nevis.card.")
        Task { @MainActor in
            if isCard && self.isReviewing {
                completionHandler([])
            } else {
                completionHandler([.banner, .sound])
            }
        }
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let info = response.notification.request.content.userInfo
        let target = info["target"] as? String
        let cardId = info["cardId"] as? String
        if target == "flashcards" {
            Task { @MainActor in
                self.requestedCardId = cardId
                self.openFlashcardsRequested = true
            }
        } else if target == "tasks" {
            Task { @MainActor in
                self.openTasksRequested = true
            }
        }
        completionHandler()
    }
}

@MainActor
final class TaskReminderManager: ObservableObject {
    static let shared = TaskReminderManager()

    @Published private(set) var reminders: [String: Date] = [:]

    private let center = UNUserNotificationCenter.current()
    private let prefix = "nevis.task."
    private let storageKey = "nevis.taskReminders"

    private init() {
        load()
    }

    func reminderDate(for taskId: String) -> Date? {
        guard let d = reminders[taskId], d > Date() else { return nil }
        return d
    }

    func setReminder(for task: TaskItem, at date: Date) async -> Bool {
        let granted = await CardReminderScheduler.shared.requestPermissionIfNeeded(force: true)
        guard granted else { return false }

        let id = prefix + task.id
        center.removePendingNotificationRequests(withIdentifiers: [id])

        let content = UNMutableNotificationContent()
        content.title = phrase("Task reminder", "یادآور کار")
        content.body = task.text
        content.sound = .default
        content.userInfo = ["target": "tasks", "taskId": task.id]

        let comps = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
        let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: false)
        let req = UNNotificationRequest(identifier: id, content: content, trigger: trigger)
        try? await center.add(req)

        reminders[task.id] = date
        save()
        return true
    }

    func removeReminder(for taskId: String) {
        let id = prefix + taskId
        center.removePendingNotificationRequests(withIdentifiers: [id])
        if reminders.removeValue(forKey: taskId) != nil {
            save()
        }
    }

    private func load() {
        guard let raw = UserDefaults.standard.dictionary(forKey: storageKey) as? [String: Double] else { return }
        let now = Date()
        var out: [String: Date] = [:]
        for (k, ts) in raw {
            let d = Date(timeIntervalSince1970: ts)
            if d > now { out[k] = d }
        }
        reminders = out
    }

    private func save() {
        let raw = reminders.mapValues { $0.timeIntervalSince1970 }
        UserDefaults.standard.set(raw, forKey: storageKey)
    }
}
