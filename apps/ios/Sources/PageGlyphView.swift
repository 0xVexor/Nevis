import SwiftUI

/// Renders any canonical Nevis 24×24 stroke glyph generated from the shared catalog
/// (`apps/web/src/ds/iconData.ts` + `iconSetData.ts`) with identical geometry across
/// Desktop Web, Installed PWA, iOS WKWebView, and Native iOS SwiftUI.
struct NevisGlyphView: View {
    let name: String
    let size: CGFloat
    let color: Color
    var strokeWidth: CGFloat = 1.8

    static func hasGlyph(_ name: String) -> Bool {
        NevisPageGlyphs.all[name] != nil
    }

    var body: some View {
        let layers = NevisPageGlyphs.all[name] ?? []
        ZStack {
            ForEach(Array(layers.enumerated()), id: \.offset) { _, layer in
                NevisGlyphPathShape(encoded: layer.path)
                    .stroke(
                        color.opacity(layer.opacity),
                        style: StrokeStyle(
                            lineWidth: max(1.0, strokeWidth * (size / 24.0)),
                            lineCap: .round,
                            lineJoin: .round
                        )
                    )
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

private struct NevisGlyphPathShape: Shape {
    let encoded: String

    func path(in rect: CGRect) -> Path {
        var path = Path()
        let sx = rect.width / 24.0
        let sy = rect.height / 24.0
        let ox = rect.minX
        let oy = rect.minY
        let tokens = encoded.split(separator: " ")
        var idx = 0

        func nextDouble() -> CGFloat {
            guard idx < tokens.count, let v = Double(tokens[idx]) else { return 0 }
            idx += 1
            return CGFloat(v)
        }

        while idx < tokens.count {
            let cmd = tokens[idx]
            idx += 1
            switch cmd {
            case "M":
                let x = ox + nextDouble() * sx
                let y = oy + nextDouble() * sy
                path.move(to: CGPoint(x: x, y: y))
            case "L":
                let x = ox + nextDouble() * sx
                let y = oy + nextDouble() * sy
                path.addLine(to: CGPoint(x: x, y: y))
            case "C":
                let x1 = ox + nextDouble() * sx
                let y1 = oy + nextDouble() * sy
                let x2 = ox + nextDouble() * sx
                let y2 = oy + nextDouble() * sy
                let x = ox + nextDouble() * sx
                let y = oy + nextDouble() * sy
                path.addCurve(
                    to: CGPoint(x: x, y: y),
                    control1: CGPoint(x: x1, y: y1),
                    control2: CGPoint(x: x2, y: y2)
                )
            case "Z":
                path.closeSubpath()
            default:
                break
            }
        }
        return path
    }
}
