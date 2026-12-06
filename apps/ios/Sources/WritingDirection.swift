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
}

extension View {
    func contentDirection(_ text: String) -> some View {
        environment(\.layoutDirection, WritingDirection.layout(text, fallback: Persian.active ? .rightToLeft : .leftToRight))
    }
}
