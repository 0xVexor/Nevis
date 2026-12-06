import Foundation
import Security
import SwiftUI

enum NevisAppGroup {
    static let keychainService = "pro.manaz.nevis.widget.snapshot"
    static let keychainAccount = "snapshot.v2"

    private static var accessGroup: String? {
        guard let prefix = Bundle.main.infoDictionary?["AppIdentifierPrefix"] as? String, !prefix.isEmpty else {
            // Fallback: read from embedded provisioning/entitlements prefix if not in Info.plist
            return nil
        }
        return "\(prefix)pro.manaz.nevis.nativestudy"
    }

    static func writeData(_ data: Data) {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: keychainAccount,
        ]
        if let group = accessGroup {
            query[kSecAttrAccessGroup as String] = group
        }
        SecItemDelete(query as CFDictionary)
        var add = query
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        let status = SecItemAdd(add as CFDictionary, nil)
        if status != errSecSuccess && accessGroup != nil {
            // Retry without explicit access group if Team prefix differs
            var fallback = query
            fallback.removeValue(forKey: kSecAttrAccessGroup as String)
            SecItemDelete(fallback as CFDictionary)
            fallback[kSecValueData as String] = data
            fallback[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
            SecItemAdd(fallback as CFDictionary, nil)
        }
    }

    static func readData() -> Data? {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: keychainAccount,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        if let group = accessGroup {
            query[kSecAttrAccessGroup as String] = group
        }
        var out: AnyObject?
        var status = SecItemCopyMatching(query as CFDictionary, &out)
        if status != errSecSuccess && accessGroup != nil {
            query.removeValue(forKey: kSecAttrAccessGroup as String)
            status = SecItemCopyMatching(query as CFDictionary, &out)
        }
        return status == errSecSuccess ? (out as? Data) : nil
    }
}

struct WidgetNoteItem: Codable, Identifiable {
    let id: String
    let title: String
    let modified: Double
}

struct WidgetTaskItem: Codable, Identifiable {
    let id: String
    let text: String
    let pageId: String
    let pageTitle: String
}

struct WidgetCardItem: Codable, Identifiable {
    let id: String
    let question: String
    let answer: String
    let deckTitle: String
    let due: Bool
}

struct WidgetSnapshot: Codable {
    var updatedAt: Double
    var spaceName: String?
    var accentHex: String
    var totalPages: Int
    var openTasksCount: Int
    var doneTasksCount: Int
    var dueCardsCount: Int
    var totalCardsCount: Int
    var activeDays14: [Int]
    var recentNotes: [WidgetNoteItem]
    var openTasks: [WidgetTaskItem]
    var cards: [WidgetCardItem]
    var cardIndex: Int
    var showingAnswer: Bool
    var pendingToggledTaskIds: [String]

    var currentCard: WidgetCardItem? {
        guard !cards.isEmpty else { return nil }
        let idx = ((cardIndex % cards.count) + cards.count) % cards.count
        return cards[idx]
    }

    static let empty = WidgetSnapshot(
        updatedAt: Date().timeIntervalSince1970,
        spaceName: "Nevis",
        accentHex: "#087f74",
        totalPages: 0,
        openTasksCount: 0,
        doneTasksCount: 0,
        dueCardsCount: 0,
        totalCardsCount: 0,
        activeDays14: Array(repeating: 0, count: 14),
        recentNotes: [],
        openTasks: [],
        cards: [],
        cardIndex: 0,
        showingAnswer: false,
        pendingToggledTaskIds: []
    )

    static func load() -> WidgetSnapshot? {
        guard let data = NevisAppGroup.readData() else { return nil }
        return try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
    }

    func save() {
        guard let data = try? JSONEncoder().encode(self) else { return }
        NevisAppGroup.writeData(data)
    }

    var accentColor: Color {
        let hex = accentHex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        guard hex.count == 6, let val = UInt64(hex, radix: 16) else {
            return Color(red: 0.03, green: 0.50, blue: 0.45)
        }
        return Color(
            red: Double((val >> 16) & 0xff) / 255.0,
            green: Double((val >> 8) & 0xff) / 255.0,
            blue: Double(val & 0xff) / 255.0
        )
    }
}
