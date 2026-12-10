import SwiftUI

@MainActor
final class AppPreferences: ObservableObject {
    @AppStorage("nevis.theme") var theme = "system" { didSet { objectWillChange.send() } }
    @AppStorage("nevis.accent") var accent = "" { didSet { objectWillChange.send() } }
    @AppStorage("nevis.preset") var appearancePreset = "calm" { didSet { objectWillChange.send() } }
    @AppStorage("nevis.radius") var radius: Double = 10 { didSet { objectWillChange.send() } }
    @AppStorage("nevis.font") var font = "vazir" { didSet { objectWillChange.send() } }
    @AppStorage("nevis.fontEn") var fontEn = "" { didSet { objectWillChange.send() } }
    @AppStorage("nevis.fontSize") var fontSize: Double = 16 { didSet { objectWillChange.send() } }
    @AppStorage("nevis.reduceMotion") var reduceMotion = false { didSet { objectWillChange.send() } }
    @AppStorage("nevis.showIcons") var showIcons = true { didSet { objectWillChange.send() } }
    @AppStorage("nevis.showCovers") var showCovers = true { didSet { objectWillChange.send() } }
    @AppStorage("nevis.cardReminders") var cardReminders = true { didSet { objectWillChange.send() } }

    var colorScheme: ColorScheme? {
        switch theme {
        case "light": return .light
        case "dark": return .dark
        default: return nil
        }
    }

    var accentColor: Color { Paper.accent(hex: accent.isEmpty ? nil : accent) }
    var washColor: Color { Paper.tintWash(hex: accent.isEmpty ? nil : accent) }
    var cardRadius: CGFloat { CGFloat(radius) * 1.5 }
    var tileRadius: CGFloat { CGFloat(radius) }
    var smallRadius: CGFloat { max(4, CGFloat(radius) * 0.7) }

    var customFontName: String? {
        if Persian.active {
            switch font {
            case "vazir": return "Vazirmatn-Regular"
            case "estedad": return "Estedad-Regular"
            case "notosans": return "NotoSansArabic-Regular"
            case "ibm": return "IBMPlexSansArabic-Regular"
            case "kufi": return "NotoKufiArabic-Regular"
            case "naskh": return "NotoNaskhArabic-Regular"
            case "amiri": return "Amiri-Regular"
            default: return nil
            }
        } else {
            switch fontEn {
            case "": return "InstrumentSans-Regular"
            case "inter": return "Inter-Regular"
            case "jakarta": return "PlusJakartaSans-Regular"
            case "sourceserif": return "SourceSerif4-Regular"
            case "jetbrains": return "JetBrainsMono-Regular"
            default: return nil
            }
        }
    }

    var appFont: Font { appFont(size: 16) }

    func appFont(size: CGFloat) -> Font {
        if let name = customFontName { return .custom(name, size: size) }
        return .system(size: size)
    }

    func syncAppIcon() {
        guard UIApplication.shared.supportsAlternateIcons else { return }
        let target: String?
        if accent.isEmpty {
            target = nil
        } else {
            let candidates: [(name: String?, r: CGFloat, g: CGFloat, b: CGFloat)] = [
                (nil, 0x08/255.0, 0x7f/255.0, 0x74/255.0),
                ("AppIcon-Violet", 0x68/255.0, 0x57/255.0, 0xf0/255.0),
                ("AppIcon-Blue",   0x3b/255.0, 0x6c/255.0, 0xf6/255.0),
                ("AppIcon-Green",  0x22/255.0, 0xb0/255.0, 0x7d/255.0),
                ("AppIcon-Coral",  0xef/255.0, 0x5b/255.0, 0x4f/255.0),
            ]
            if let ui = UIColor(hex: accent) {
                var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
                ui.getRed(&r, green: &g, blue: &b, alpha: &a)
                target = candidates.min(by: {
                    let d1 = pow($0.r - r, 2) + pow($0.g - g, 2) + pow($0.b - b, 2)
                    let d2 = pow($1.r - r, 2) + pow($1.g - g, 2) + pow($1.b - b, 2)
                    return d1 < d2
                })?.name
            } else {
                target = nil
            }
        }
        guard UIApplication.shared.alternateIconName != target else { return }
        UIApplication.shared.setAlternateIconName(target) { _ in }
    }

    var enginePayload: [String: Any] {
        [
            "theme": theme,
            "accent": accent.isEmpty ? NSNull() : accent,
            "appearancePreset": "calm",
            "radius": Int(radius),
            "font": font,
            "fontEn": fontEn.isEmpty ? NSNull() : fontEn,
            "fontSize": Int(fontSize),
            "reduceMotion": reduceMotion,
            "showIcons": showIcons,
            "showCovers": showCovers,
            "cardReminders": cardReminders,
            "lang": Persian.active ? "fa" : "en",
        ]
    }

    func reset() {
        theme = "system"
        accent = ""
        appearancePreset = "calm"
        radius = 10
        font = "vazir"
        fontEn = ""
        fontSize = 16
        reduceMotion = false
        showIcons = true
        showCovers = true
        cardReminders = true
    }
}
