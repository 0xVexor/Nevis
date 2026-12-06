import UIKit

enum LegacyNotes {
    private struct Note: Codable { let id, title: String; let modified: Date }

    static func drafts() throws -> [[String: Any]] {
        let defaults = UserDefaults.standard
        let notes: [Note]
        if let data = defaults.data(forKey: "native-study-documents-v1") {
            notes = try JSONDecoder().decode([Note].self, from: data)
        } else if defaults.object(forKey: "native-study-title-v1") != nil || defaults.object(forKey: "native-study-body-v1") != nil {
            notes = [Note(id: "v1", title: defaults.string(forKey: "native-study-title-v1") ?? "", modified: Date())]
        } else { return [] }
        return try notes.map { note in
            var runs: [[String: Any]] = []
            if let data = defaults.data(forKey: "native-study-body-" + note.id) {
                guard let body = try NSKeyedUnarchiver.unarchivedObject(ofClass: NSAttributedString.self, from: data) else {
                    throw CocoaError(.coderReadCorrupt)
                }
                body.enumerateAttribute(.font, in: NSRange(location: 0, length: body.length)) { font, range, _ in
                    runs.append(["text": (body.string as NSString).substring(with: range),
                                 "bold": (font as? UIFont)?.fontDescriptor.symbolicTraits.contains(.traitBold) ?? false])
                }
            }
            // The one pre-index prototype note needs a deterministic id across interrupted imports.
            let id = note.id == "v1" ? "00000000-0000-7000-8000-000000000001" : note.id.lowercased()
            let text = runs.compactMap { $0["text"] as? String }.joined()
            let block: [String: Any] = ["id": freshID(), "kind": "paragraph", "text": text, "runs": runs, "checked": false]
            return ["id": id, "title": note.title, "modified": note.modified.timeIntervalSince1970 * 1000,
                    "blocks": [block]]
        }
    }
}
