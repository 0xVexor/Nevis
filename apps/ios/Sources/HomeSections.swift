import SwiftUI
import UIKit

struct HorizontalTabPager: UIViewControllerRepresentable {
    @Binding var selection: Int
    let isRTL: Bool
    let reduceMotion: Bool
    let pages: [AnyView]

    func makeCoordinator() -> Coordinator {
        Coordinator(parent: self)
    }

    func makeUIViewController(context: Context) -> PagerController {
        let vc = PagerController(pages: pages, initialSelection: selection, isRTL: isRTL)
        vc.scrollView.delegate = context.coordinator
        return vc
    }

    func updateUIViewController(_ vc: PagerController, context: Context) {
        context.coordinator.parent = self
        vc.update(pages: pages, selection: selection, isRTL: isRTL, animated: !reduceMotion)
    }

    final class Coordinator: NSObject, UIScrollViewDelegate {
        var parent: HorizontalTabPager

        init(parent: HorizontalTabPager) {
            self.parent = parent
        }

        func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) {
            syncSelection(from: scrollView)
        }

        func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) {
            if !decelerate {
                syncSelection(from: scrollView)
            }
        }

        func scrollViewDidEndScrollingAnimation(_ scrollView: UIScrollView) {
            syncSelection(from: scrollView)
        }

        private func syncSelection(from scrollView: UIScrollView) {
            let w = scrollView.bounds.width
            guard w > 0, !parent.pages.isEmpty else { return }
            let slot = max(0, min(parent.pages.count - 1, Int(round(scrollView.contentOffset.x / w))))
            let nextTab = parent.isRTL ? (parent.pages.count - 1 - slot) : slot
            if parent.selection != nextTab {
                DispatchQueue.main.async {
                    self.parent.selection = nextTab
                }
            }
        }
    }

    final class PagerController: UIViewController {
        let scrollView = UIScrollView()
        private var hosts: [UIHostingController<AnyView>] = []
        private var currentSelection: Int
        private var currentIsRTL: Bool
        private var lastSize: CGSize = .zero

        init(pages: [AnyView], initialSelection: Int, isRTL: Bool) {
            self.currentSelection = initialSelection
            self.currentIsRTL = isRTL
            super.init(nibName: nil, bundle: nil)
            self.hosts = pages.map { view in
                let hc = UIHostingController(rootView: view)
                hc.view.backgroundColor = .clear
                if #available(iOS 16.4, *) {
                    hc.safeAreaRegions = [.keyboard]
                }
                return hc
            }
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { fatalError() }

        override func viewDidLoad() {
            super.viewDidLoad()
            view.backgroundColor = .clear
            scrollView.backgroundColor = .clear
            scrollView.isPagingEnabled = true
            scrollView.showsHorizontalScrollIndicator = false
            scrollView.showsVerticalScrollIndicator = false
            scrollView.bounces = true
            scrollView.alwaysBounceHorizontal = true
            scrollView.alwaysBounceVertical = false
            scrollView.isDirectionalLockEnabled = true
            scrollView.contentInsetAdjustmentBehavior = .never
            scrollView.keyboardDismissMode = .interactive
            scrollView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            scrollView.frame = view.bounds
            view.addSubview(scrollView)

            for hc in hosts {
                addChild(hc)
                scrollView.addSubview(hc.view)
                hc.didMove(toParent: self)
            }
        }

        override func viewDidLayoutSubviews() {
            super.viewDidLayoutSubviews()
            let size = scrollView.bounds.size
            guard size.width > 0, size.height > 0, !hosts.isEmpty else { return }
            let count = hosts.count
            scrollView.contentSize = CGSize(width: size.width * CGFloat(count), height: size.height)
            for (index, hc) in hosts.enumerated() {
                let slot = currentIsRTL ? (count - 1 - index) : index
                let target = CGRect(x: CGFloat(slot) * size.width, y: 0, width: size.width, height: size.height)
                if hc.view.frame != target {
                    hc.view.frame = target
                }
            }
            if size != lastSize {
                lastSize = size
                let slot = currentIsRTL ? (count - 1 - currentSelection) : currentSelection
                let clamped = max(0, min(count - 1, slot))
                scrollView.setContentOffset(CGPoint(x: CGFloat(clamped) * size.width, y: 0), animated: false)
            }
        }

        func update(pages: [AnyView], selection: Int, isRTL: Bool, animated: Bool) {
            if pages.count == hosts.count {
                for (hc, view) in zip(hosts, pages) {
                    hc.rootView = view
                }
            }
            let rtlChanged = currentIsRTL != isRTL
            currentIsRTL = isRTL
            currentSelection = selection

            if rtlChanged {
                view.setNeedsLayout()
            }

            let w = scrollView.bounds.width
            guard w > 0, !hosts.isEmpty else { return }
            let slot = max(0, min(hosts.count - 1, isRTL ? (hosts.count - 1 - selection) : selection))
            let targetX = CGFloat(slot) * w
            if !scrollView.isDragging && !scrollView.isTracking && !scrollView.isDecelerating && abs(scrollView.contentOffset.x - targetX) > 1 {
                scrollView.setContentOffset(CGPoint(x: targetX, y: 0), animated: animated)
            }
        }
    }
}

struct WidgetCardSheet: Identifiable {
    let id = UUID()
    let title: String
    let cards: [FlashcardItem]
}

struct HomeActivityCard: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences

    var body: some View {
        let cal = Calendar.current
        let todayStart = cal.startOfDay(for: Date())
        let counts: [Int] = (0..<14).map { offset in
            let dayOffset = 13 - offset
            guard let day = cal.date(byAdding: .day, value: -dayOffset, to: todayStart),
                  let next = cal.date(byAdding: .day, value: 1, to: day) else { return 0 }
            let startMs = day.timeIntervalSince1970 * 1000
            let endMs = next.timeIntervalSince1970 * 1000
            let editedPages = library.pages.filter { $0.modified >= startMs && $0.modified < endMs }.count
            let reviewed = library.reviewTimes.filter { $0 >= startMs && $0 < endMs }.count
            return editedPages + reviewed
        }
        let maxCount = max(1, counts.max() ?? 1)
        let activeDays = counts.filter { $0 > 0 }.count

        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label(phrase("14-day activity", "فعالیت ۱۴ روز گذشته"), systemImage: "chart.bar.fill")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(prefs.accentColor)
                Spacer()
                Text(phrase("\(activeDays) active days", "\(activeDays) روز فعال"))
                    .font(.caption2.weight(.medium))
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }

            HStack(alignment: .bottom, spacing: 5) {
                ForEach(Array(counts.enumerated()), id: \.offset) { idx, count in
                    let isToday = idx == 13
                    let fraction = count == 0 ? 0.14 : max(0.24, CGFloat(count) / CGFloat(maxCount))
                    RoundedRectangle(cornerRadius: 4, style: .continuous)
                        .fill(count > 0 ? prefs.accentColor.opacity(isToday ? 1.0 : 0.42 + 0.48 * fraction) : Paper.border.opacity(0.65))
                        .frame(maxWidth: .infinity)
                        .frame(height: 30 * fraction)
                }
            }
            .frame(height: 32, alignment: .bottom)
        }
        .padding(14)
        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
    }
}

struct HomeActionTile: View {
    @EnvironmentObject private var prefs: AppPreferences
    let title: String
    let subtitle: String
    let icon: String
    let tint: Color
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 11) {
                Image(systemName: icon)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(tint)
                    .frame(width: 36, height: 36)
                    .background(tint.opacity(0.13), in: RoundedRectangle(cornerRadius: prefs.smallRadius))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Spacer(minLength: 0)
            }
            .padding(12)
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.tileRadius))
            .overlay(RoundedRectangle(cornerRadius: prefs.tileRadius).strokeBorder(Paper.border, lineWidth: 0.7))
        }
        .buttonStyle(.plain)
    }
}

struct LaunchSplashOverlay: View {
    @EnvironmentObject private var prefs: AppPreferences
    let featherProgress: CGFloat
    let shaftProgress: CGFloat
    let splashAnimated: Bool
    let wordmarkShown: Bool

    var body: some View {
        ZStack {
            Paper.canvas.ignoresSafeArea()
            RadialGradient(
                colors: [prefs.accentColor.opacity(0.14), prefs.accentColor.opacity(0.03), .clear],
                center: .center,
                startRadius: 10,
                endRadius: 280
            )
            .ignoresSafeArea()

            VStack(spacing: 14) {
                ZStack {
                    QuillFeatherShape()
                        .trim(from: 0, to: featherProgress)
                        .stroke(prefs.accentColor, style: StrokeStyle(lineWidth: 5.25, lineCap: .round, lineJoin: .round))
                    QuillShaftShape()
                        .trim(from: 0, to: shaftProgress)
                        .stroke(prefs.accentColor, style: StrokeStyle(lineWidth: 5.25, lineCap: .round, lineJoin: .round))
                }
                .frame(width: 84, height: 84)
                .scaleEffect(splashAnimated ? 1 : 0.86)
                .opacity(splashAnimated ? 1 : 0)

                HStack(spacing: 0) {
                    Text(phrase("Nevis", "نویس"))
                        .font(.system(size: 26, weight: .semibold, design: .default))
                        .foregroundStyle(.primary)
                    Text(".")
                        .font(.system(size: 32, weight: .bold, design: .default))
                        .foregroundStyle(prefs.accentColor)
                }
                .opacity(wordmarkShown ? 1 : 0)
                .offset(y: wordmarkShown ? 0 : 6)
            }
        }
        .transition(.opacity)
        .zIndex(20)
        .allowsHitTesting(false)
    }
}

struct HomeTopBar: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    let onWorkspaceMenu: () -> Void
    let onQuickVoice: () -> Void
    let onTodayNote: () -> Void
    let onGraph: () -> Void
    let onSearch: () -> Void
    let onSettings: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                onWorkspaceMenu()
            } label: {
                HStack(spacing: 7) {
                    Image("Quill")
                        .renderingMode(.template)
                        .resizable()
                        .scaledToFit()
                        .foregroundStyle(prefs.accentColor)
                        .frame(width: 19, height: 19)
                    Text(library.space?.name ?? phrase("On my iPhone", "روی آیفون من"))
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    Image(systemName: "chevron.down")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.secondary)
                }
                .padding(.horizontal, 11)
                .padding(.vertical, 8)
                .background(Paper.card.opacity(0.9), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
            }
            .buttonStyle(.plain)

            Spacer(minLength: 8)

            HStack(spacing: 8) {
                if library.writable {
                    iconButton("mic", label: phrase("Voice note", "یادداشت صوتی"), action: onQuickVoice)
                    iconButton("calendar.badge.plus", label: phrase("Today's note", "یادداشت امروز"), action: onTodayNote)
                }
                iconButton("point.3.connected.trianglepath.dotted", label: phrase("Graph", "گراف"), action: onGraph)
                iconButton("magnifyingglass", label: phrase("Search pages", "جست‌وجوی صفحه‌ها"), action: onSearch)
                iconButton("gearshape", label: phrase("Settings", "تنظیمات"), action: onSettings)
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 6)
    }

    private func iconButton(_ symbol: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(.primary)
                .frame(width: 36, height: 36)
                .background(Paper.card.opacity(0.9), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

struct HomeContinueCard: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var prefs: AppPreferences
    let latest: PageSummary?
    let title: String
    let recentWeekCount: Int
    let onOpen: () -> Void

    var body: some View {
        Button(action: onOpen) {
            ZStack(alignment: .topTrailing) {
                Image("Quill")
                    .renderingMode(.template)
                    .resizable()
                    .scaledToFit()
                    .foregroundStyle(prefs.accentColor)
                    .frame(width: 92, height: 92)
                    .opacity(0.08)
                    .padding(.top, 14)
                    .padding(.trailing, 14)

                VStack(alignment: .leading, spacing: 12) {
                    HStack(spacing: 8) {
                        Label(phrase("Continue writing", "ادامهٔ نوشتن"), systemImage: "bookmark.fill")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(prefs.accentColor)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        Spacer()
                        if let latest {
                            Text(Date(timeIntervalSince1970: latest.modified / 1000), style: .relative)
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    }

                    HStack(spacing: 10) {
                        if prefs.showIcons, let icon = latest?.icon, !icon.isEmpty {
                            PageIconView(icon: icon, fallback: "doc.text.fill", boxSize: 34, cornerRadius: prefs.smallRadius)
                        }
                        Text(WritingDirection.bidi(title, override: latest?.titleDir))
                            .font(.title2.bold())
                            .foregroundStyle(.primary)
                            .lineLimit(2)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .contentDirection(title, override: latest?.titleDir)
                    }

                    if let preview = latest?.preview, !preview.isEmpty {
                        Text(WritingDirection.bidi(preview, override: latest?.previewDir))
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .lineLimit(3)
                            .lineSpacing(3)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .contentDirection(preview, override: latest?.previewDir)
                    } else {
                        Text(phrase("Your calm desk for notes, ideas, and structured thinking.", "میز آرام یادداشت‌ها، ایده‌ها و نوشته‌های شما."))
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }

                    HStack {
                        if recentWeekCount > 0 {
                            HStack(spacing: 5) {
                                Circle().fill(prefs.accentColor).frame(width: 6, height: 6)
                                Text(phrase("\(recentWeekCount) active this week", "\(recentWeekCount) سند فعال این هفته"))
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        Spacer()
                        HStack(spacing: 6) {
                            Text(library.pages.isEmpty ? phrase("New page", "صفحهٔ جدید") : phrase("Keep writing", "ادامه بده"))
                                .font(.subheadline.weight(.semibold))
                            Image(systemName: "arrow.forward")
                                .font(.caption.weight(.bold))
                        }
                        .foregroundStyle(prefs.accentColor)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(prefs.accentColor.opacity(0.24), lineWidth: 0.7))
                    }
                    .padding(.top, 4)
                }
                .padding(18)
            }
            .background(
                LinearGradient(
                    colors: [Paper.card, prefs.accentColor.opacity(0.025)],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
            )
            .clipShape(RoundedRectangle(cornerRadius: prefs.cardRadius))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius).strokeBorder(Paper.border, lineWidth: 0.8))
            .shadow(color: .black.opacity(0.04), radius: 12, y: 5)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("continue")
    }
}

struct HomeRecentPagesCard: View {
    @EnvironmentObject private var prefs: AppPreferences
    let recents: [PageSummary]
    let onSeeAll: () -> Void
    let onOpen: (PageSummary) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(phrase("Recent pages", "صفحه‌های اخیر"))
                    .font(.headline)
                Spacer()
                Button {
                    UISelectionFeedbackGenerator().selectionChanged()
                    onSeeAll()
                } label: {
                    HStack(spacing: 4) {
                        Text(phrase("See all", "همه"))
                        Image(systemName: Persian.active ? "chevron.left" : "chevron.right")
                            .font(.caption2.weight(.bold))
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(prefs.accentColor)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(prefs.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                }
                .buttonStyle(.plain)
            }

            VStack(spacing: 0) {
                let visibleRecents = Array(recents.prefix(5))
                ForEach(Array(visibleRecents.enumerated()), id: \.element.id) { index, page in
                    Button { onOpen(page) } label: {
                        HStack(spacing: 12) {
                            PageIconView(icon: prefs.showIcons ? page.icon : nil, fallback: "doc.text.fill", boxSize: 38, cornerRadius: prefs.smallRadius)

                            VStack(alignment: .leading, spacing: 3) {
                                Text(WritingDirection.bidi(page.name, override: page.titleDir))
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(.primary)
                                    .lineLimit(1)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .contentDirection(page.name, override: page.titleDir)

                                if !page.preview.isEmpty {
                                    Text(WritingDirection.bidi(page.preview, override: page.previewDir))
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                        .lineLimit(1)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                        .contentDirection(page.preview, override: page.previewDir)
                                }
                            }

                            Text(Date(timeIntervalSince1970: page.modified / 1000), style: .relative)
                                .font(.caption2.weight(.medium))
                                .foregroundStyle(.secondary)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 4)
                                .background(Paper.backdrop, in: RoundedRectangle(cornerRadius: max(5, prefs.smallRadius * 0.65), style: .continuous))

                            Image(systemName: Persian.active ? "chevron.left" : "chevron.right")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(.tertiary)
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 11)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)

                    if index < visibleRecents.count - 1 {
                        Divider().padding(.leading, 64)
                    }
                }
            }
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
        }
    }
}
