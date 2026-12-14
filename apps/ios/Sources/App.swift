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

    private static let symbolMap: [String: String] = [
        // Navigation & Workspace
        "home": "house", "tasks": "checklist", "templates": "square.grid.2x2", "folder": "folder.fill",
        // Arrows & Direction
        "arrow-up": "arrow.up", "arrow-down": "arrow.down", "arrow-left": "arrow.left", "arrow-right": "arrow.right",
        "arrow-up-right": "arrow.up.right", "arrow-down-left": "arrow.down.left",
        "chevron-up": "chevron.up", "chevron-down": "chevron.down", "chevron-left": "chevron.left", "chevron-right": "chevron.right",
        "chevrons-up-down": "chevron.up.chevron.down", "chevrons-down-up": "chevron.down",
        "corner-down-right": "arrow.turn.down.right", "move": "arrow.up.and.down.and.arrow.left.and.right",
        "maximize": "arrow.up.left.and.arrow.down.right", "minimize": "arrow.down.right.and.arrow.up.left",
        "swap": "arrow.left.arrow.right", "repeat": "repeat", "refresh": "arrow.clockwise",
        // Actions
        "plus": "plus", "minus": "minus", "x": "xmark", "check": "checkmark", "check-circle": "checkmark.circle.fill",
        "pencil": "pencil", "trash": "trash", "copy": "doc.on.doc", "scissors": "scissors", "clipboard": "clipboard",
        "download": "arrow.down.circle", "upload": "arrow.up.circle", "share": "square.and.arrow.up",
        "link": "link", "unlink": "link", "external-link": "arrow.up.right.square",
        "search": "magnifyingglass", "zoom-in": "plus.magnifyingglass", "zoom-out": "minus.magnifyingglass",
        "filter": "line.3.horizontal.decrease.circle", "sort": "arrow.up.arrow.down", "sort-asc": "arrow.up.arrow.down",
        "more-horizontal": "ellipsis", "more-vertical": "ellipsis", "settings": "gearshape.fill",
        "eye": "eye.fill", "eye-off": "eye.slash.fill", "lock": "lock.fill", "unlock": "lock.open.fill",
        "pin": "pin.fill", "history": "clock.arrow.circlepath", "undo": "arrow.uturn.backward", "redo": "arrow.uturn.forward",
        "power": "power",
        // Files & Documents
        "file": "doc", "file-text": "doc.text", "file-code": "chevron.left.forwardslash.chevron.right",
        "file-image": "photo", "file-audio": "waveform", "file-video": "film", "file-archive": "archivebox",
        "file-spreadsheet": "tablecells", "file-slides": "rectangle.stack", "file-pdf": "doc.richtext",
        "file-data": "cylinder", "file-font": "textformat", "file-design": "paintbrush.pointed.fill",
        "file-book": "book.closed.fill", "file-3d": "cube.fill", "file-key": "key.fill", "file-app": "app.fill",
        "folder-open": "folder.fill", "folder-plus": "folder.badge.plus", "folder-tree": "folder.fill",
        "paperclip": "paperclip", "inbox": "tray.fill", "save": "square.and.arrow.down", "printer": "printer.fill",
        // Editor & Formatting
        "bold": "bold", "italic": "italic", "underline": "underline", "strikethrough": "strikethrough",
        "heading": "textformat.size", "type": "textformat", "list": "list.bullet", "list-ordered": "list.number",
        "checklist": "checklist", "quote": "quote.bubble.fill", "code": "chevron.left.forwardslash.chevron.right",
        "code-block": "terminal", "table": "tablecells", "columns": "rectangle.split.2x1", "columns-3": "rectangle.split.3x1",
        "rows": "rectangle.split.1x2", "image": "photo", "video": "video.fill", "divider": "minus",
        "align-left": "text.alignleft", "align-center": "text.aligncenter", "align-right": "text.alignright",
        "align-justify": "text.justify", "indent": "increase.indent", "outdent": "decrease.indent",
        "highlight": "highlighter", "sigma": "sum", "diagram": "point.3.connected.trianglepath.dotted",
        "callout": "text.bubble.fill", "toggle": "chevron.right.circle", "mention": "at",
        "comment": "bubble.left.fill", "emoji": "face.smiling", "text-direction": "paragraphsign",
        "clear-format": "textformat",
        // Table & Markdown
        "row-above": "tablecells", "row-below": "tablecells", "row-delete": "tablecells",
        "col-left": "tablecells", "col-right": "tablecells", "col-delete": "tablecells",
        "head-row": "tablecells", "head-col": "tablecells", "cell-merge": "tablecells",
        "cell-split": "tablecells", "table-delete": "tablecells", "select-all": "checkmark.square",
        "markdown": "doc.plaintext", "blocks": "square.grid.2x2.fill",
        // Drawing
        "pointer": "cursorarrow", "hand": "hand.raised.fill", "square": "square", "rhombus": "diamond",
        "triangle": "triangle", "circle": "circle", "arrow-tool": "arrow.up.right", "line": "line.diagonal",
        "eraser": "eraser.fill",
        // Data & Views
        "database": "tablecells", "board": "rectangle.3.group.fill", "calendar": "calendar",
        "timeline": "calendar.day.timeline.leading", "chart-bar": "chart.bar.fill", "chart-line": "chart.xyaxis.line",
        "chart-pie": "chart.pie.fill", "map": "map.fill", "gallery": "photo.on.rectangle.angled",
        "feed": "list.bullet.rectangle", "form": "list.clipboard", "dashboard": "square.grid.2x2.fill",
        "formula": "function", "relation": "arrow.triangle.branch", "graph": "point.3.connected.trianglepath.dotted",
        "tag": "tag.fill", "hash": "number", "cards": "rectangle.on.rectangle.angled",
        // System & General
        "sun": "sun.max.fill", "moon": "moon.fill", "monitor": "desktopcomputer", "globe": "globe",
        "keyboard": "keyboard", "command": "command", "bell": "bell.fill", "bell-off": "bell.slash.fill",
        "info": "info.circle.fill", "help": "questionmark.circle.fill", "warning": "exclamationmark.triangle.fill",
        "error": "xmark.octagon.fill", "shield": "shield.fill", "key": "key.fill",
        "user": "person.fill", "users": "person.2.fill", "cloud": "cloud.fill", "cloud-off": "icloud.slash.fill",
        "wifi": "wifi", "terminal": "terminal.fill", "bug": "ant.fill", "sparkles": "sparkles",
        "plug": "powerplug.fill", "vault": "lock.shield.fill", "layers": "square.3.layers.3d",
        "panel-left": "sidebar.left", "panel-right": "sidebar.right",
        // Lifestyle & Study
        "book": "book.fill", "bookmark": "bookmark.fill", "bookopen": "book.pages.fill", "notebook": "note.text",
        "star": "star.fill", "heart": "heart.fill", "flag": "flag.fill", "target": "scope",
        "trophy": "trophy.fill", "medal": "medal.fill", "crown": "crown.fill", "diamond": "suit.diamond.fill",
        "rocket": "paperplane.fill", "gift": "gift.fill", "bulb": "lightbulb.fill", "brush": "paintbrush.fill",
        "palette": "paintpalette.fill", "camera": "camera.fill", "music": "music.note", "headphones": "headphones",
        "mic": "mic.fill", "game": "gamecontroller.fill", "puzzle": "puzzlepiece.fill",
        "coffee": "cup.and.saucer.fill", "apple": "leaf.fill", "cake": "birthday.cake.fill",
        "graduation": "graduationcap.fill", "flask": "flask.fill", "atom": "atom", "dna": "allergens",
        "telescope": "binoculars.fill", "planet": "globe.americas.fill", "calculator": "plus.forwardslash.minus",
        "ruler": "ruler.fill", "dumbbell": "dumbbell.fill", "heartbeat": "heart.text.square.fill",
        "pill": "pills.fill", "plane": "airplane", "car": "car.fill", "bike": "bicycle",
        "compass": "safari.fill", "anchor": "anchor", "umbrella": "umbrella.fill", "tree": "tree.fill",
        "flower": "camera.macro", "leaf": "leaf.fill", "sprout": "leaf.fill", "mountain": "mountain.2.fill",
        "paw": "pawprint.fill", "newspaper": "newspaper.fill", "briefcase": "briefcase.fill",
        "wallet": "wallet.pass.fill", "chart": "chart.bar.fill", "pie": "chart.pie.fill",
    ]

    private var resolved: (emoji: String?, symbol: String, tint: Color) {
        if let icon, !icon.isEmpty {
            if icon.hasPrefix("i:") {
                let raw = String(icon.dropFirst(2))
                let parts = raw.split(separator: "@", maxSplits: 1).map(String.init)
                let name = parts.first ?? ""
                let tint = parts.count > 1 ? Paper.accent(hex: parts[1]) : prefs.accentColor
                return (nil, Self.symbolMap[name] ?? fallback, tint)
            }
            return (icon, fallback, prefs.accentColor)
        }
        return (nil, fallback, prefs.accentColor)
    }

    var body: some View {
        let state = resolved
        Group {
            if let emoji = state.emoji {
                Text(emoji)
                    .font(.system(size: boxSize * 0.54))
            } else {
                Image(systemName: state.symbol)
                    .font(.system(size: boxSize * 0.44, weight: .semibold))
                    .foregroundStyle(state.tint)
            }
        }
        .frame(width: boxSize, height: boxSize)
        .background(state.tint.opacity(0.12), in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
    }
}
