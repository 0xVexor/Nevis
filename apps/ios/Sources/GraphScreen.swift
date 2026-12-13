import SwiftUI

struct GraphScreen: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    let onOpen: (String, Bool) -> Void

    @State private var selectedId: String?
    @State private var connectedOnly = false
    @State private var query = ""
    @State private var positions: [String: CGPoint] = [:]
    @State private var pan: CGSize = .zero
    @State private var dragDelta: CGSize = .zero
    @State private var scale: CGFloat = 1.0
    @State private var zoomDelta: CGFloat = 1.0
    @State private var draggingNodeId: String?
    @State private var draggingNodeStart: CGPoint?
    @State private var canvasSize: CGSize = .zero

    private var visibleNodes: [GraphNode] {
        var nodes = library.graph.nodes.filter { !$0.isFolder }
        if connectedOnly {
            let linked = Set(library.graph.edges.flatMap { $0 })
            nodes = nodes.filter { linked.contains($0.id) }
        }
        return nodes
    }

    private var visibleEdges: [(String, String)] {
        let ids = Set(visibleNodes.map(\.id))
        return library.graph.edges.compactMap { pair in
            guard pair.count == 2, ids.contains(pair[0]), ids.contains(pair[1]) else { return nil }
            return (pair[0], pair[1])
        }
    }

    private var degreeMap: [String: Int] {
        var counts: [String: Int] = [:]
        for (a, b) in visibleEdges {
            counts[a, default: 0] += 1
            counts[b, default: 0] += 1
        }
        return counts
    }

    private var neighborsOfSelected: Set<String> {
        guard let selectedId else { return [] }
        var out: Set<String> = [selectedId]
        for (a, b) in visibleEdges {
            if a == selectedId { out.insert(b) }
            if b == selectedId { out.insert(a) }
        }
        return out
    }

    private var matchingIds: Set<String> {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return [] }
        return Set(visibleNodes.filter { $0.name.localizedStandardContains(q) }.map(\.id))
    }

    var body: some View {
        VStack(spacing: 0) {
            DSNavigationBar(title: phrase("Graph", "گراف دانش"), onBack: { dismiss() })
            controlsBar

            GeometryReader { geo in
                let center = CGPoint(x: geo.size.width / 2, y: geo.size.height / 2)
                let currentScale = max(0.22, min(3.2, scale * zoomDelta))
                let offsetX = pan.width + dragDelta.width
                let offsetY = pan.height + dragDelta.height

                ZStack(alignment: .bottom) {
                    if visibleNodes.isEmpty {
                        VStack(spacing: 12) {
                            Image(systemName: "point.3.connected.trianglepath.dotted")
                                .font(.system(size: 38))
                                .foregroundStyle(prefs.accentColor.opacity(0.65))
                            Text(connectedOnly
                                 ? phrase("No linked pages yet.", "هنوز پیوندی بین صفحه‌ها نیست.")
                                 : phrase("Create pages and link them with [[ to see your knowledge graph.", "صفحه‌ها را با [[ به هم پیوند بزنید تا گراف دانش شما شکل بگیرد."))
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                                .multilineTextAlignment(.center)
                                .padding(.horizontal, 28)
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else {
                        Canvas { context, size in
                            let deg = degreeMap
                            let activeNeighbors = neighborsOfSelected
                            let matches = matchingIds

                            // Subtle architectural dot grid
                            let gridStep: CGFloat = max(18, 28 * min(1.4, max(0.65, currentScale)))
                            let gxOffset = (offsetX.truncatingRemainder(dividingBy: gridStep) + gridStep).truncatingRemainder(dividingBy: gridStep)
                            let gyOffset = (offsetY.truncatingRemainder(dividingBy: gridStep) + gridStep).truncatingRemainder(dividingBy: gridStep)
                            var gridDots = Path()
                            var gx = gxOffset
                            while gx < size.width {
                                var gy = gyOffset
                                while gy < size.height {
                                    gridDots.addEllipse(in: CGRect(x: gx - 0.9, y: gy - 0.9, width: 1.8, height: 1.8))
                                    gy += gridStep
                                }
                                gx += gridStep
                            }
                            context.fill(gridDots, with: .color(Paper.border.opacity(0.55)))

                            func screenPoint(_ id: String) -> CGPoint? {
                                guard let pt = positions[id] else { return nil }
                                return CGPoint(
                                    x: center.x + pt.x * currentScale + offsetX,
                                    y: center.y + pt.y * currentScale + offsetY
                                )
                            }

                            // Curved edges with subtle arc
                            for (from, to) in visibleEdges {
                                guard let p1 = screenPoint(from), let p2 = screenPoint(to) else { continue }
                                let dx = p2.x - p1.x
                                let dy = p2.y - p1.y
                                let dist = hypot(dx, dy)
                                guard dist > 1 else { continue }
                                let mid = CGPoint(x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5)
                                let curve = min(22.0, dist * 0.10)
                                let ctrl = CGPoint(x: mid.x - (dy / dist) * curve, y: mid.y + (dx / dist) * curve)

                                var path = Path()
                                path.move(to: p1)
                                path.addQuadCurve(to: p2, control: ctrl)

                                let highlighted = selectedId != nil && (from == selectedId || to == selectedId)
                                let dimmed = selectedId != nil && !highlighted
                                if highlighted {
                                    context.stroke(
                                        path,
                                        with: .color(prefs.accentColor.opacity(0.24)),
                                        lineWidth: 5.0
                                    )
                                }
                                context.stroke(
                                    path,
                                    with: .color(highlighted ? prefs.accentColor : Color.secondary.opacity(dimmed ? 0.12 : 0.32)),
                                    lineWidth: highlighted ? 2.1 : 1.15
                                )
                            }

                            // Nodes
                            let sortedNodes = visibleNodes.sorted {
                                let s0 = $0.id == selectedId ? 1000 : (deg[$0.id] ?? 0)
                                let s1 = $1.id == selectedId ? 1000 : (deg[$1.id] ?? 0)
                                return s0 < s1
                            }

                            for node in sortedNodes {
                                guard let pt = screenPoint(node.id) else { continue }
                                guard pt.x > -80 && pt.x < size.width + 80 && pt.y > -80 && pt.y < size.height + 80 else { continue }

                                let d = deg[node.id] ?? 0
                                let baseR = 7.0 + min(13.0, sqrt(Double(d)) * 5.2)
                                let radius = baseR * min(1.35, max(0.62, currentScale))
                                let isSelected = node.id == selectedId
                                let isMatch = matches.contains(node.id)
                                let isNeighbor = selectedId != nil && activeNeighbors.contains(node.id)
                                let isDimmed = (selectedId != nil && !activeNeighbors.contains(node.id)) || (!matches.isEmpty && !isMatch)

                                // Soft halo for selected / matched / hubs
                                if (isSelected || isMatch || (d >= 2 && !isDimmed)) {
                                    let haloR = radius + (isSelected || isMatch ? 7.5 : 4.5)
                                    let halo = Path(ellipseIn: CGRect(x: pt.x - haloR, y: pt.y - haloR, width: haloR * 2, height: haloR * 2))
                                    context.fill(halo, with: .color(prefs.accentColor.opacity(isSelected || isMatch ? 0.24 : 0.12)))
                                }

                                let circle = Path(ellipseIn: CGRect(x: pt.x - radius, y: pt.y - radius, width: radius * 2, height: radius * 2))
                                let fillColor: Color = (isSelected || isMatch || isNeighbor)
                                    ? prefs.accentColor
                                    : (d > 0 ? prefs.accentColor.opacity(0.78) : Color.secondary.opacity(0.42))

                                context.fill(circle, with: .color(fillColor.opacity(isDimmed ? 0.22 : 1.0)))
                                context.stroke(
                                    circle,
                                    with: .color((isSelected || isMatch ? Color.white : Paper.canvas).opacity(isDimmed ? 0.25 : 0.90)),
                                    lineWidth: isSelected || isMatch ? 2.2 : 1.3
                                )

                                let showLabel = isSelected || isMatch || isNeighbor
                                    || (currentScale > 0.72 && d > 0)
                                    || (currentScale > 1.05)
                                    || (visibleNodes.count <= 24 && currentScale > 0.52)

                                if showLabel {
                                    let labelText = node.name.count > 22 ? String(node.name.prefix(21)) + "…" : node.name
                                    let text = Text(labelText)
                                        .font(.system(size: isSelected ? 12 : 10.5, weight: isSelected || isMatch ? .bold : .medium))
                                        .foregroundColor(isDimmed ? .secondary.opacity(0.35) : .primary)
                                    context.draw(text, at: CGPoint(x: pt.x, y: pt.y + radius + 11), anchor: .center)
                                }
                            }
                        }
                        .contentShape(Rectangle())
                        .gesture(
                            DragGesture(minimumDistance: 0)
                                .onChanged { value in
                                    if draggingNodeId == nil && abs(value.translation.width) <= 6 && abs(value.translation.height) <= 6 {
                                        if let hitId = nearestNodeId(at: value.startLocation, center: center, scale: currentScale, offsetX: offsetX, offsetY: offsetY) {
                                            draggingNodeId = hitId
                                            draggingNodeStart = positions[hitId]
                                        }
                                    }
                                    if let hitId = draggingNodeId, let startPt = draggingNodeStart {
                                        positions[hitId] = CGPoint(
                                            x: startPt.x + value.translation.width / currentScale,
                                            y: startPt.y + value.translation.height / currentScale
                                        )
                                    } else if abs(value.translation.width) > 4 || abs(value.translation.height) > 4 {
                                        dragDelta = value.translation
                                    }
                                }
                                .onEnded { value in
                                    if abs(value.translation.width) <= 6 && abs(value.translation.height) <= 6 {
                                        selectNearestNode(at: value.location, center: center, scale: currentScale, offsetX: offsetX, offsetY: offsetY)
                                    } else if draggingNodeId == nil {
                                        pan.width += value.translation.width
                                        pan.height += value.translation.height
                                    }
                                    draggingNodeId = nil
                                    draggingNodeStart = nil
                                    dragDelta = .zero
                                }
                        )
                        .gesture(
                            MagnificationGesture()
                                .onChanged { zoomDelta = $0 }
                                .onEnded { val in
                                    scale = max(0.22, min(3.2, scale * val))
                                    zoomDelta = 1.0
                                }
                        )

                        // Top-leading stats badge
                        VStack {
                            HStack {
                                HStack(spacing: 6) {
                                    Circle().fill(prefs.accentColor).frame(width: 6, height: 6)
                                    Text(phrase("\(visibleNodes.count) pages · \(visibleEdges.count) links", "\(visibleNodes.count) صفحه · \(visibleEdges.count) پیوند"))
                                        .font(.caption2.weight(.semibold).monospacedDigit())
                                        .foregroundStyle(.secondary)
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(Paper.card.opacity(0.92), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                                Spacer()
                            }
                            .padding(.horizontal, 16)
                            .padding(.top, 6)
                            Spacer()
                        }
                        .allowsHitTesting(false)

                        if let selectedId, let node = visibleNodes.first(where: { $0.id == selectedId }) {
                            selectedCard(node, degree: degreeMap[node.id] ?? 0)
                                .padding(16)
                                .transition(prefs.reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                        }
                    }
                }
                .onAppear {
                    canvasSize = geo.size
                    fitToViewport(size: geo.size, animated: false)
                }
                .onChange(of: geo.size) { newSize in
                    canvasSize = newSize
                }
            }
        }
        .background(Paper.backdrop.ignoresSafeArea())
        .nevisNavigationContainer()
        .task {
            await library.loadGraph()
            recomputeLayout()
            fitToViewport(size: canvasSize, animated: false)
        }
        .onChange(of: visibleNodes.count) { _ in
            recomputeLayout()
            fitToViewport(size: canvasSize, animated: true)
        }
    }

    private var controlsBar: some View {
        HStack(spacing: 10) {
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                TextField(phrase("Find node…", "جست‌وجو در گراف…"), text: $query)
                    .font(.subheadline)
                    .contentDirection(query)
                if !query.isEmpty {
                    Button { query = "" } label: { Image(systemName: "xmark.circle.fill").font(.caption) }
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

            Button {
                UISelectionFeedbackGenerator().selectionChanged()
                connectedOnly.toggle()
            } label: {
                Text(connectedOnly ? phrase("Linked", "متصل‌ها") : phrase("All", "همه"))
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(connectedOnly ? .white : prefs.accentColor)
                    .padding(.horizontal, 11)
                    .padding(.vertical, 8)
                    .background(connectedOnly ? prefs.accentColor : prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
            }
            .buttonStyle(.plain)

            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                fitToViewport(size: canvasSize, animated: true)
            } label: {
                Label(phrase("Fit", "میزان"), systemImage: "viewfinder")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
    }

    private func selectedCard(_ node: GraphNode, degree: Int) -> some View {
        let linkedNeighbors = visibleNodes.filter { $0.id != node.id && neighborsOfSelected.contains($0.id) }
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                PageIconView(icon: prefs.showIcons ? (node.icon.isEmpty ? nil : node.icon) : nil, fallback: "doc.text", boxSize: 38, cornerRadius: prefs.smallRadius)
                VStack(alignment: .leading, spacing: 2) {
                    Text(WritingDirection.bidi(node.name, override: node.titleDir))
                        .font(.subheadline.weight(.bold))
                        .lineLimit(1)
                        .contentDirection(node.name, override: node.titleDir)
                    Text(degree == 0 ? phrase("No links", "بدون پیوند") : phrase("\(degree) connections", "\(degree) پیوند"))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Button {
                    onOpen(node.id, false)
                } label: {
                    HStack(spacing: 4) {
                        Text(phrase("Open", "باز کردن"))
                        Image(systemName: "arrow.up.forward")
                    }
                    .font(.caption.weight(.bold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                }
                .buttonStyle(.plain)
            }

            if !linkedNeighbors.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(linkedNeighbors.prefix(8)) { neighbor in
                            Button {
                                focusNode(neighbor.id)
                            } label: {
                                Text(neighbor.name)
                                    .font(.caption2.weight(.medium))
                                    .foregroundStyle(prefs.accentColor)
                                    .lineLimit(1)
                                    .padding(.horizontal, 9)
                                    .padding(.vertical, 5)
                                    .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: max(5, prefs.smallRadius * 0.7), style: .continuous))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
        .padding(14)
        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.8))
        .shadow(color: .black.opacity(0.14), radius: 14, y: 6)
    }

    private func focusNode(_ id: String) {
        UISelectionFeedbackGenerator().selectionChanged()
        withAnimation(prefs.reduceMotion ? nil : .spring(response: 0.3, dampingFraction: 0.85)) {
            selectedId = id
            if let pt = positions[id] {
                pan = CGSize(width: -pt.x * scale, height: -pt.y * scale)
            }
        }
    }

    private func nearestNodeId(at tap: CGPoint, center: CGPoint, scale: CGFloat, offsetX: CGFloat, offsetY: CGFloat) -> String? {
        var bestId: String?
        var bestDist: CGFloat = 30
        for node in visibleNodes {
            guard let pt = positions[node.id] else { continue }
            let sx = center.x + pt.x * scale + offsetX
            let sy = center.y + pt.y * scale + offsetY
            let dist = hypot(tap.x - sx, tap.y - sy)
            if dist < bestDist {
                bestDist = dist
                bestId = node.id
            }
        }
        return bestId
    }

    private func selectNearestNode(at tap: CGPoint, center: CGPoint, scale: CGFloat, offsetX: CGFloat, offsetY: CGFloat) {
        let bestId = nearestNodeId(at: tap, center: center, scale: scale, offsetX: offsetX, offsetY: offsetY)
        if bestId != nil { UISelectionFeedbackGenerator().selectionChanged() }
        withAnimation(prefs.reduceMotion ? nil : .easeOut(duration: 0.16)) { selectedId = bestId }
    }

    private func fitToViewport(size: CGSize, animated: Bool) {
        guard size.width > 20, size.height > 20, !positions.isEmpty else { return }
        let xs = positions.values.map(\.x)
        let ys = positions.values.map(\.y)
        guard let minX = xs.min(), let maxX = xs.max(), let minY = ys.min(), let maxY = ys.max() else { return }
        let spanW = max(120, maxX - minX + 90)
        let spanH = max(120, maxY - minY + 90)
        let targetScale = max(0.28, min(1.45, min((size.width - 36) / spanW, (size.height - 64) / spanH)))
        let midX = (minX + maxX) * 0.5
        let midY = (minY + maxY) * 0.5
        let apply = {
            scale = targetScale
            pan = CGSize(width: -midX * targetScale, height: -midY * targetScale)
        }
        if animated && !prefs.reduceMotion {
            withAnimation(.spring(response: 0.34, dampingFraction: 0.86)) { apply() }
        } else {
            apply()
        }
    }

    private func recomputeLayout() {
        let nodes = visibleNodes
        let edges = visibleEdges
        guard !nodes.isEmpty else { positions = [:]; return }

        var deg: [String: Int] = [:]
        for (u, v) in edges {
            deg[u, default: 0] += 1
            deg[v, default: 0] += 1
        }

        // Separate linked nodes (constellation) from isolated nodes (clean outer orbit)
        let linkedNodes = nodes.filter { (deg[$0.id] ?? 0) > 0 }.sorted { (deg[$0.id] ?? 0) > (deg[$1.id] ?? 0) }
        let isolatedNodes = nodes.filter { (deg[$0.id] ?? 0) == 0 }

        var pts: [String: CGPoint] = [:]
        let goldenAngle = Double.pi * (3.0 - sqrt(5.0))

        // Fibonacci spiral initial layout for linked nodes so even 100+ nodes never start stacked
        let linkedSpacing = max(46.0, min(68.0, 56.0 + Double(linkedNodes.count) * 0.25))
        for (idx, node) in linkedNodes.enumerated() {
            let r = idx == 0 ? 0.0 : linkedSpacing * sqrt(Double(idx))
            let theta = Double(idx) * goldenAngle
            pts[node.id] = CGPoint(x: cos(theta) * r, y: sin(theta) * r)
        }

        // Cooled Fruchterman-Reingold force-directed layout for linked nodes
        if linkedNodes.count > 1 {
            let area = max(180000.0, Double(linkedNodes.count) * 9500.0)
            let k = sqrt(area / Double(linkedNodes.count))
            let iterations = linkedNodes.count > 80 ? 55 : 80
            for step in 0..<iterations {
                let temp = max(1.5, 42.0 * (1.0 - Double(step) / Double(iterations)))
                var disp: [String: CGPoint] = Dictionary(uniqueKeysWithValues: linkedNodes.map { ($0.id, .zero) })

                for i in 0..<linkedNodes.count {
                    let a = linkedNodes[i].id
                    guard let pa = pts[a] else { continue }
                    for j in (i + 1)..<linkedNodes.count {
                        let b = linkedNodes[j].id
                        guard let pb = pts[b] else { continue }
                        let dx = pa.x - pb.x
                        let dy = pa.y - pb.y
                        let dist = max(8.0, hypot(dx, dy))
                        let rep = (k * k) / dist
                        let fx = (dx / dist) * rep
                        let fy = (dy / dist) * rep
                        disp[a]?.x += fx; disp[a]?.y += fy
                        disp[b]?.x -= fx; disp[b]?.y -= fy
                    }
                }

                for (u, v) in edges {
                    guard let pu = pts[u], let pv = pts[v] else { continue }
                    let dx = pv.x - pu.x
                    let dy = pv.y - pu.y
                    let dist = max(1.0, hypot(dx, dy))
                    let att = (dist * dist) / k
                    let fx = (dx / dist) * att
                    let fy = (dy / dist) * att
                    disp[u]?.x += fx; disp[u]?.y += fy
                    disp[v]?.x -= fx; disp[v]?.y -= fy
                }

                for node in linkedNodes {
                    guard let p = pts[node.id], var d = disp[node.id] else { continue }
                    // Gentle centering pull scaled by degree so hubs anchor clusters
                    let pull = 0.04 + min(0.06, Double(deg[node.id] ?? 0) * 0.01)
                    d.x -= p.x * pull * k * 0.18
                    d.y -= p.y * pull * k * 0.18
                    let mag = max(1.0, hypot(d.x, d.y))
                    let stepDist = min(mag, temp)
                    pts[node.id] = CGPoint(
                        x: p.x + (d.x / mag) * stepDist,
                        y: p.y + (d.y / mag) * stepDist
                    )
                }
            }
        }

        // Place isolated nodes cleanly around the outer perimeter (or spiral if all are isolated)
        if !isolatedNodes.isEmpty {
            if linkedNodes.isEmpty {
                for (idx, node) in isolatedNodes.enumerated() {
                    let r = idx == 0 ? 0.0 : 54.0 * sqrt(Double(idx) + 0.4)
                    let theta = Double(idx) * goldenAngle
                    pts[node.id] = CGPoint(x: cos(theta) * r, y: sin(theta) * r)
                }
            } else {
                let maxLinkedR = pts.values.map { hypot($0.x, $0.y) }.max() ?? 80.0
                let baseOrbit = max(130.0, maxLinkedR + 68.0)
                let ringStep = 46.0
                var placed = 0
                var ring = 0
                while placed < isolatedNodes.count {
                    let r = baseOrbit + Double(ring) * ringStep
                    let capacity = max(8, Int((2.0 * Double.pi * r) / 56.0))
                    let take = min(capacity, isolatedNodes.count - placed)
                    for k in 0..<take {
                        let node = isolatedNodes[placed + k]
                        let angle = (Double(k) / Double(take)) * 2.0 * Double.pi + Double(ring) * 0.35
                        pts[node.id] = CGPoint(x: cos(angle) * r, y: sin(angle) * r)
                    }
                    placed += take
                    ring += 1
                }
            }
        }

        positions = pts
    }
}
