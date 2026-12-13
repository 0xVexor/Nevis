import SwiftUI

enum WritingDirection {
    // UAX #9 first strong character. Digits, emoji and punctuation do not choose a side.
    private static let strong = try! NSRegularExpression(pattern: #"([\p{bc=R}\p{bc=AL}])|\p{bc=L}"#)
    static func layout(_ text: String, override: String? = nil, fallback: LayoutDirection) -> LayoutDirection {
        if override == "rtl" { return .rightToLeft }
        if override == "ltr" { return .leftToRight }
        guard let match = strong.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) else { return fallback }
        return match.range(at: 1).location == NSNotFound ? .leftToRight : .rightToLeft
    }

    static func bidi(_ text: String, override: String? = nil) -> String {
        guard override == "rtl" || override == "ltr" else { return text }
        let mark = override == "rtl" ? "\u{200F}" : "\u{200E}"
        return text
            .split(separator: "\n", omittingEmptySubsequences: false)
            .map { $0.isEmpty ? "" : mark + String($0) }
            .joined(separator: "\n")
    }
}

extension View {
    func contentDirection(_ text: String, override: String? = nil) -> some View {
        environment(\.layoutDirection, WritingDirection.layout(text, override: override, fallback: Persian.active ? .rightToLeft : .leftToRight))
    }
}
