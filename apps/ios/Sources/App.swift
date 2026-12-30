import SwiftUI
import CoreText

@main
struct NevisMobile: App {
    @StateObject private var library = Library()
    @StateObject private var prefs = AppPreferences()

    init() {
        Self.registerBundledFonts()
        UIScrollView.appearance().showsVerticalScrollIndicator = false
        UIScrollView.appearance().showsHorizontalScrollIndicator = false
    }

    private static func registerBundledFonts() {
        let urls = (Bundle.main.urls(forResourcesWithExtension: "ttf", subdirectory: nil) ?? [])
            + (Bundle.main.urls(forResourcesWithExtension: "ttf", subdirectory: "Fonts") ?? [])
        for url in urls {
            CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
        }
    }

    var body: some Scene {
        WindowGroup {
            Home().environmentObject(library).environmentObject(prefs)
                .environment(\.layoutDirection, Persian.active ? .rightToLeft : .leftToRight)
                .environment(\.locale, Persian.active ? Locale(identifier: "fa_IR") : .current)
                .environment(\.font, prefs.appFont)
                .scrollIndicators(.hidden)
                .preferredColorScheme(prefs.colorScheme)
                .tint(prefs.accentColor)
                .task {
                    prefs.syncAppIcon()
                    await library.start()
                    await library.applyPreferences(prefs)
                }
        }
    }
}

enum Persian {
    static var active: Bool { Locale.preferredLanguages.first?.hasPrefix("fa") == true }
}

func phrase(_ english: String, _ persian: String) -> String { Persian.active ? persian : english }

enum Paper {
    static let ink = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0.42, green: 0.84, blue: 0.76, alpha: 1)
        : UIColor(red: 0.02, green: 0.40, blue: 0.36, alpha: 1) })
    static let wash = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0.09, green: 0.20, blue: 0.18, alpha: 1)
        : UIColor(red: 0.89, green: 0.95, blue: 0.93, alpha: 1) })
    static let canvas = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0x19 / 255.0, green: 0x1c / 255.0, blue: 0x20 / 255.0, alpha: 1)
        : UIColor(red: 0xfc / 255.0, green: 0xfc / 255.0, blue: 0xfb / 255.0, alpha: 1) })
    static let backdrop = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0x13 / 255.0, green: 0x16 / 255.0, blue: 0x19 / 255.0, alpha: 1)
        : UIColor(red: 0xf6 / 255.0, green: 0xf4 / 255.0, blue: 0xef / 255.0, alpha: 1) })
    static let card = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0x22 / 255.0, green: 0x26 / 255.0, blue: 0x2c / 255.0, alpha: 1)
        : UIColor(red: 1, green: 1, blue: 1, alpha: 1) })
    static let border = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0x36 / 255.0, green: 0x3d / 255.0, blue: 0x47 / 255.0, alpha: 1)
        : UIColor(red: 0xe7 / 255.0, green: 0xe4 / 255.0, blue: 0xdb / 255.0, alpha: 1) })

    static func accent(hex: String?) -> Color {
        guard let hex, let ui = UIColor(hex: hex) else { return ink }
        return Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? ui.blendedWithWhite(0.26) : ui })
    }

    static func tintWash(hex: String?) -> Color {
        guard let hex, let ui = UIColor(hex: hex) else { return wash }
        return Color(uiColor: ui).opacity(0.16)
    }
}

extension UIColor {
    convenience init?(hex: String) {
        let raw = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        guard raw.count == 6, let val = UInt64(raw, radix: 16) else { return nil }
        self.init(
            red: CGFloat((val >> 16) & 0xff) / 255,
            green: CGFloat((val >> 8) & 0xff) / 255,
            blue: CGFloat(val & 0xff) / 255,
            alpha: 1
        )
    }

    func blendedWithWhite(_ amount: CGFloat) -> UIColor {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        guard getRed(&r, green: &g, blue: &b, alpha: &a) else { return self }
        let t = max(0, min(1, amount))
        return UIColor(red: r + (1 - r) * t, green: g + (1 - g) * t, blue: b + (1 - b) * t, alpha: a)
    }
}

func freshID() -> String {
    var bytes = UUID().uuid
    let time = UInt64(Date().timeIntervalSince1970 * 1000)
    withUnsafeMutableBytes(of: &bytes) { raw in
        for index in 0..<6 { raw[index] = UInt8(truncatingIfNeeded: time >> (8 * (5 - index))) }
        raw[6] = (raw[6] & 15) | 0x70
    }
    return UUID(uuid: bytes).uuidString.lowercased()
}

struct PageRoute: Identifiable {
    let id: String
    let editing: Bool
}

struct PageSummary: Codable, Identifiable {
    let id, title, preview: String
    let icon: String?
    let titleDir: String?
    let previewDir: String?
    let modified: Double
    var name: String { title.isEmpty ? phrase("Untitled", "بدون عنوان") : title }
    var emoji: String? {
        guard let icon, !icon.isEmpty, !icon.hasPrefix("i:") else { return nil }
        return icon
    }
}

struct PageIconView: View {
    @EnvironmentObject private var prefs: AppPreferences
    let icon: String?
    var fallback: String = "doc.text"
    var boxSize: CGFloat = 36
    var cornerRadius: CGFloat = 8

    private var resolved: (emoji: String?, glyphName: String?, fallbackSymbol: String, tint: Color) {
        if let icon, !icon.isEmpty {
            if icon.hasPrefix("i:") {
                let raw = String(icon.dropFirst(2))
                let parts = raw.split(separator: "@", maxSplits: 1).map(String.init)
                let name = parts.first ?? ""
                let tint = parts.count > 1 ? Paper.accent(hex: parts[1]) : prefs.accentColor
                if NevisGlyphView.hasGlyph(name) {
                    return (nil, name, fallback, tint)
                }
                return (nil, nil, fallback, tint)
            }
            return (icon, nil, fallback, prefs.accentColor)
        }
        return (nil, nil, fallback, prefs.accentColor)
    }

    var body: some View {
        let state = resolved
        Group {
            if let emoji = state.emoji {
                Text(emoji)
                    .font(.system(size: boxSize * 0.54))
            } else if let glyphName = state.glyphName {
                NevisGlyphView(name: glyphName, size: boxSize * 0.52, color: state.tint)
            } else {
                Image(systemName: state.fallbackSymbol)
                    .font(.system(size: boxSize * 0.44, weight: .semibold))
                    .foregroundStyle(state.tint)
            }
        }
        .frame(width: boxSize, height: boxSize)
        .background(state.tint.opacity(0.12), in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
    }
}
