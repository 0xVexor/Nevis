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
