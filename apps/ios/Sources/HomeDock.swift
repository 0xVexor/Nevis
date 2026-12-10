import SwiftUI

private struct DockFrameKey: PreferenceKey {
    static var defaultValue: [Int: CGRect] = [:]
    static func reduce(value: inout [Int: CGRect], nextValue: () -> [Int: CGRect]) {
        value.merge(nextValue()) { _, new in new }
    }
}

struct HomeDock: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    @Binding var tab: Int
    @Binding var showNewSheet: Bool
    let onQuickCreate: () -> Void

    @State private var dockDragX: CGFloat? = nil
    @State private var dockHovered: Int? = nil
    @State private var dockFrames: [Int: CGRect] = [:]

    var body: some View {
        let dockRadius = max(20, prefs.cardRadius + 6)
        HStack {
            Spacer(minLength: 0)
            ZStack(alignment: .top) {
                HStack(spacing: 6) {
                    dockTabItem(0, "house", activeSymbol: "house.fill", label: phrase("Home", "خانه"))
                    dockTabItem(1, "doc.text", activeSymbol: "doc.text.fill", label: phrase("Pages", "صفحه‌ها"))
                    dockTabItem(2, "folder", activeSymbol: "folder.fill", label: phrase("Files", "فایل‌ها"))

                    Rectangle()
                        .fill(Paper.border)
                        .frame(width: 1, height: 28)
                        .padding(.horizontal, 2)

                    let plusState = dockScale(for: 3, active: false)
                    Button {
                        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                        showNewSheet = true
                    } label: {
                        VStack(spacing: 3) {
                            Image(systemName: "plus")
                                .font(.system(size: 16, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(width: 34, height: 34)
                                .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: max(10, prefs.smallRadius), style: .continuous))
                                .shadow(color: prefs.accentColor.opacity(0.25), radius: 5, y: 2)
                                .scaleEffect(plusState.scale)
                                .offset(y: plusState.lift)
                            Text(phrase("New", "جدید"))
                                .font(.system(size: 9.5, weight: .medium))
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                        }
                        .frame(width: 48, height: 52)
                        .background(
                            GeometryReader { geo in
                                Color.clear.preference(key: DockFrameKey.self, value: [3: geo.frame(in: .named("mac-dock"))])
                            }
                        )
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(phrase("New page", "صفحهٔ جدید"))
                    .accessibilityIdentifier("create")
                    .disabled(!library.writable)
                    .opacity(library.writable ? 1 : 0.45)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background {
                    RoundedRectangle(cornerRadius: dockRadius, style: .continuous)
                        .fill(.ultraThinMaterial)
                        .overlay(RoundedRectangle(cornerRadius: dockRadius, style: .continuous).fill(Paper.card.opacity(0.48)))
                }
                .overlay(
                    RoundedRectangle(cornerRadius: dockRadius, style: .continuous)
                        .strokeBorder(
                            LinearGradient(colors: [.white.opacity(0.55), Paper.border], startPoint: .top, endPoint: .bottom),
                            lineWidth: 0.8
                        )
                )
                .shadow(color: .black.opacity(0.12), radius: 20, y: 8)
                .overlay(alignment: .topLeading) {
                    if let hovered = dockHovered, let frame = dockFrames[hovered] {
                        Text(dockTitle(for: hovered))
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.primary)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                            .shadow(color: .black.opacity(0.10), radius: 8, y: 3)
                            .fixedSize()
                            .position(x: frame.midX, y: -22)
                            .allowsHitTesting(false)
                            .transition(prefs.reduceMotion ? .opacity : .opacity.combined(with: .scale(scale: 0.9)))
                    }
                }
                .coordinateSpace(name: "mac-dock")
                .onPreferenceChange(DockFrameKey.self) { dockFrames.merge($0) { _, new in new } }
                .simultaneousGesture(
                    DragGesture(minimumDistance: 2, coordinateSpace: .named("mac-dock"))
                        .onChanged { value in
                            dockDragX = value.location.x
                            let validKeys = library.writable ? [0, 1, 2, 3] : [0, 1, 2]
                            let nearest = validKeys.min { a, b in
                                abs((dockFrames[a]?.midX ?? .greatestFiniteMagnitude) - value.location.x) <
                                abs((dockFrames[b]?.midX ?? .greatestFiniteMagnitude) - value.location.x)
                            }
                            if let nearest, nearest != dockHovered {
                                UISelectionFeedbackGenerator().selectionChanged()
                                if prefs.reduceMotion {
                                    dockHovered = nearest
                                    if nearest < 3, tab != nearest { tab = nearest }
                                } else {
                                    withAnimation(.spring(response: 0.18, dampingFraction: 0.72)) {
                                        dockHovered = nearest
                                        if nearest < 3, tab != nearest { tab = nearest }
                                    }
                                }
                            }
                        }
                        .onEnded { _ in
                            let released = dockHovered
                            if prefs.reduceMotion {
                                dockDragX = nil
                                dockHovered = nil
                            } else {
                                withAnimation(.spring(response: 0.24, dampingFraction: 0.72)) {
                                    dockDragX = nil
                                    dockHovered = nil
                                }
                            }
                            if released == 3, library.writable {
                                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                                onQuickCreate()
                            }
                        }
                )
            }
            Spacer(minLength: 0)
        }
        .padding(.bottom, 6)
    }

    private func dockTitle(for index: Int) -> String {
        switch index {
        case 0: return phrase("Home", "خانه")
        case 1: return phrase("Pages", "صفحه‌ها")
        case 2: return phrase("Files", "فایل‌ها")
        default: return phrase("New page", "صفحهٔ جدید")
        }
    }

    private func dockScale(for index: Int, active: Bool) -> (scale: CGFloat, lift: CGFloat) {
        if let x = dockDragX, let mid = dockFrames[index]?.midX {
            let d = abs(x - mid)
            let norm = max(0, 1 - d / 88.0)
            let curve = norm * norm
            return (1.0 + 0.34 * curve, -10.0 * curve)
        }
        return (active ? 1.03 : 1.0, 0)
    }

    private func dockTabItem(_ value: Int, _ symbol: String, activeSymbol: String, label: String) -> some View {
        let active = tab == value
        let state = dockScale(for: value, active: active)
        return Button {
            guard tab != value else { return }
            UISelectionFeedbackGenerator().selectionChanged()
            if prefs.reduceMotion {
                tab = value
            } else {
                withAnimation(.spring(response: 0.22, dampingFraction: 0.66)) { tab = value }
            }
        } label: {
            VStack(spacing: 3) {
                ZStack(alignment: .bottom) {
                    Image(systemName: active ? activeSymbol : symbol)
                        .font(.system(size: 17, weight: active ? .semibold : .regular))
                        .foregroundStyle(active ? prefs.accentColor : .secondary)
                        .frame(width: 38, height: 34)
                        .background(
                            RoundedRectangle(cornerRadius: max(10, prefs.smallRadius), style: .continuous)
                                .fill(active ? prefs.accentColor.opacity(0.14) : Color.primary.opacity(0.05))
                        )
                        .scaleEffect(state.scale)
                        .offset(y: state.lift)
                }

                HStack(spacing: 3) {
                    if active {
                        Circle()
                            .fill(prefs.accentColor)
                            .frame(width: 4, height: 4)
                    }
                    Text(label)
                        .font(.system(size: 9.5, weight: active ? .bold : .medium))
                        .foregroundStyle(active ? prefs.accentColor : .secondary)
                        .lineLimit(1)
                }
            }
            .frame(width: 56, height: 52)
            .background(
                GeometryReader { geo in
                    Color.clear.preference(key: DockFrameKey.self, value: [value: geo.frame(in: .named("mac-dock"))])
                }
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityAddTraits(active ? .isSelected : [])
        .accessibilityIdentifier("tab-\(value)")
    }
}
