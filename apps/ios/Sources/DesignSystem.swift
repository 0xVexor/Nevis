import SwiftUI
import UIKit

struct DSBackButton: View {
    @EnvironmentObject private var prefs: AppPreferences
    let action: () -> Void

    var body: some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            action()
        } label: {
            Image(systemName: "chevron.backward")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.primary)
                .frame(width: 36, height: 36)
                .background(Paper.card.opacity(0.92), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(phrase("Back", "بازگشت"))
    }
}

struct DSCloseButton: View {
    @EnvironmentObject private var prefs: AppPreferences
    let disabled: Bool
    let action: () -> Void

    init(disabled: Bool = false, action: @escaping () -> Void) {
        self.disabled = disabled
        self.action = action
    }

    var body: some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            action()
        } label: {
            Image(systemName: "xmark")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.secondary)
                .frame(width: 36, height: 36)
                .background(Paper.card.opacity(0.92), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
        }
        .buttonStyle(.plain)
        .disabled(disabled)
        .accessibilityLabel(phrase("Close", "بستن"))
    }
}

struct EnableInteractivePopGesture: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> Controller { Controller() }
    func updateUIViewController(_ uiViewController: Controller, context: Context) {}

    final class Controller: UIViewController, UIGestureRecognizerDelegate {
        override func didMove(toParent parent: UIViewController?) {
            super.didMove(toParent: parent)
            configure()
        }

        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            configure()
        }

        private func configure() {
            guard let nav = navigationController,
                  let pop = nav.interactivePopGestureRecognizer else { return }
            pop.isEnabled = true
            pop.delegate = self
        }

        func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
            (navigationController?.viewControllers.count ?? 0) > 1
        }
    }
}

struct DSNavigationBar<Trailing: View>: View {
    let title: String?
    let onBack: () -> Void
    @ViewBuilder let trailing: () -> Trailing

    init(title: String? = nil, onBack: @escaping () -> Void, @ViewBuilder trailing: @escaping () -> Trailing = { EmptyView() }) {
        self.title = title
        self.onBack = onBack
        self.trailing = trailing
    }

    var body: some View {
        HStack(spacing: 10) {
            DSBackButton(action: onBack)
            if let title, !title.isEmpty {
                Text(title)
                    .font(.headline.weight(.bold))
                    .foregroundStyle(.primary)
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
            trailing()
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 6)
    }
}

extension View {
    func nevisNavigationContainer() -> some View {
        self
            .navigationBarBackButtonHidden(true)
            .toolbar(.hidden, for: .navigationBar)
            .background(EnableInteractivePopGesture())
    }
}

struct DesignSegmentedTabs<T: Hashable>: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Binding var selection: T
    let options: [(value: T, label: String)]
    var embedded: Bool = false

    var body: some View {
        let radius = embedded ? max(8, prefs.smallRadius) : prefs.smallRadius
        let innerRadius = max(6, radius - 3)
        HStack(spacing: 4) {
            ForEach(Array(options.enumerated()), id: \.offset) { _, option in
                let active = selection == option.value
                Button {
                    UISelectionFeedbackGenerator().selectionChanged()
                    withAnimation(prefs.reduceMotion ? nil : .spring(response: 0.24, dampingFraction: 0.85)) {
                        selection = option.value
                    }
                } label: {
                    Text(option.label)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 7)
                        .foregroundStyle(active ? .white : .secondary)
                        .background {
                            if active {
                                RoundedRectangle(cornerRadius: innerRadius, style: .continuous)
                                    .fill(prefs.accentColor)
                            }
                        }
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(4)
        .background(embedded ? Paper.backdrop : Paper.card, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
    }
}

enum SwipeAxis {
    case undecided, horizontal, vertical
}

final class SwipeCoordinator {
    static let shared = SwipeCoordinator()
    var rowActive = false
    var tabActive = false
    var suppressTabUntil: Date = .distantPast
    var isTabBlocked: Bool { rowActive || Date() < suppressTabUntil }
    func beginRow() {
        rowActive = true
        suppressTabUntil = Date().addingTimeInterval(0.45)
    }
    func endRow() {
        rowActive = false
        suppressTabUntil = Date().addingTimeInterval(0.35)
    }
}

struct SwipeDeleteRow<Content: View>: View {
    @EnvironmentObject private var prefs: AppPreferences
    let enabled: Bool
    let onDelete: () -> Void
    var onSwipingChange: ((Bool) -> Void)? = nil
    @ViewBuilder let content: () -> Content
    @State private var offsetX: CGFloat = 0
    @State private var snappedSide: CGFloat = 0 // -1 = left revealed, 1 = right revealed, 0 = closed
    @State private var dragAxis: SwipeAxis = .undecided

    var body: some View {
        ZStack {
            if enabled && abs(offsetX) > 0.5 {
                HStack {
                    deletePill
                    Spacer()
                    deletePill
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color(red: 0.83, green: 0.29, blue: 0.23))
            }

            content()
                .background(Paper.card)
                .offset(x: offsetX)
                .highPriorityGesture(
                    DragGesture(minimumDistance: 8)
                        .onChanged { value in
                            guard enabled else { return }
                            let coord = SwipeCoordinator.shared
                            if coord.tabActive {
                                dragAxis = .vertical
                                return
                            }
                            let dx = value.translation.width
                            let dy = value.translation.height
                            if dragAxis == .undecided {
                                guard max(abs(dx), abs(dy)) > 6 else { return }
                                if abs(dx) > abs(dy) * 1.25 {
                                    dragAxis = .horizontal
                                    coord.beginRow()
                                    onSwipingChange?(true)
                                } else {
                                    dragAxis = .vertical
                                    return
                                }
                            }
                            guard dragAxis == .horizontal else { return }
                            coord.beginRow()
                            offsetX = snappedSide * 88 + dx
                        }
                        .onEnded { _ in
                            let wasHorizontal = dragAxis == .horizontal
                            dragAxis = .undecided
                            if wasHorizontal {
                                SwipeCoordinator.shared.endRow()
                                onSwipingChange?(false)
                            }
                            guard enabled, wasHorizontal else { return }
                            let dist = abs(offsetX)
                            let dir: CGFloat = offsetX >= 0 ? 1 : -1
                            withAnimation(prefs.reduceMotion ? nil : .spring(response: 0.26, dampingFraction: 0.82)) {
                                if dist > 130 {
                                    UINotificationFeedbackGenerator().notificationOccurred(.warning)
                                    offsetX = dir * 420
                                    onDelete()
                                } else if dist > 48 {
                                    offsetX = dir * 88
                                    snappedSide = dir
                                } else {
                                    offsetX = 0
                                    snappedSide = 0
                                }
                            }
                        }
                )
        }
        .clipped()
    }

    private var deletePill: some View {
        Button {
            UINotificationFeedbackGenerator().notificationOccurred(.warning)
            let dir: CGFloat = offsetX >= 0 ? 1 : -1
            withAnimation(prefs.reduceMotion ? nil : .spring(response: 0.25, dampingFraction: 0.85)) {
                offsetX = dir * 420
            }
            onDelete()
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "trash.fill")
                    .font(.subheadline.weight(.semibold))
                Text(phrase("Delete", "حذف"))
                    .font(.subheadline.weight(.semibold))
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 16)
            .frame(maxHeight: .infinity)
        }
        .buttonStyle(.plain)
    }
}

struct DSActionItem: Identifiable {
    let id = UUID()
    let title: String
    let subtitle: String?
    let icon: String
    let destructive: Bool
    let action: () -> Void
}

struct DSActionMenuSheet: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    let title: String
    let subtitle: String?
    let items: [DSActionItem]

    private var sheetHeight: CGFloat {
        CGFloat(96 + items.count * 62)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title.isEmpty ? phrase("Untitled", "بدون عنوان") : title)
                    .font(.headline)
                    .foregroundStyle(.primary)
                    .lineLimit(1)
                if let sub = subtitle, !sub.isEmpty {
                    Text(sub)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }

            VStack(spacing: 0) {
                ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                    let tint = item.destructive ? Color(red: 0.83, green: 0.29, blue: 0.23) : prefs.accentColor
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        dismiss()
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
                            item.action()
                        }
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: item.icon)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(tint)
                                .frame(width: 34, height: 34)
                                .background(tint.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.title)
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(item.destructive ? tint : .primary)
                                if let sub = item.subtitle, !sub.isEmpty {
                                    Text(sub)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                        .lineLimit(1)
                                }
                            }
                            Spacer()
                            Image(systemName: Persian.active ? "chevron.left" : "chevron.right")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(.tertiary)
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 11)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)

                    if index < items.count - 1 {
                        Divider().padding(.leading, 56)
                    }
                }
            }
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .padding(.top, 20)
        .padding(.bottom, 12)
        .background(Paper.backdrop.ignoresSafeArea())
        .presentationDetents([.height(min(520, sheetHeight))])
        .presentationDragIndicator(.visible)
    }
}

struct DSConfirmSheet: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    let title: String
    let message: String
    let confirmLabel: String
    let destructive: Bool
    let onConfirm: () -> Void

    var body: some View {
        let tint = destructive ? Color(red: 0.83, green: 0.29, blue: 0.23) : prefs.accentColor
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                Image(systemName: destructive ? "trash.fill" : "checkmark.circle.fill")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(tint)
                    .frame(width: 38, height: 38)
                    .background(tint.opacity(0.12), in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                VStack(alignment: .leading, spacing: 3) {
                    Text(title)
                        .font(.headline)
                        .foregroundStyle(.primary)
                    Text(message)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: prefs.cardRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

            HStack(spacing: 10) {
                Button {
                    dismiss()
                } label: {
                    Text(phrase("Cancel", "انصراف"))
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.primary)
                        .frame(maxWidth: .infinity)
                        .frame(height: 42)
                        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                }
                .buttonStyle(.plain)

                Button {
                    dismiss()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
                        onConfirm()
                    }
                } label: {
                    Text(confirmLabel)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .frame(height: 42)
                        .background(tint, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                }
                .buttonStyle(.plain)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .padding(.top, 20)
        .padding(.bottom, 12)
        .background(Paper.backdrop.ignoresSafeArea())
        .presentationDetents([.height(215)])
        .presentationDragIndicator(.visible)
    }
}

struct DSTextPromptSheet: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    let title: String
    let placeholder: String
    let confirmLabel: String
    @State var text: String
    let onSubmit: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(title)
                .font(.headline)
                .foregroundStyle(.primary)

            TextField(placeholder, text: $text)
                .contentDirection(text)
                .padding(12)
                .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: prefs.tileRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))

            HStack(spacing: 10) {
                Button {
                    dismiss()
                } label: {
                    Text(phrase("Cancel", "انصراف"))
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.primary)
                        .frame(maxWidth: .infinity)
                        .frame(height: 42)
                        .background(Paper.card, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous).strokeBorder(Paper.border, lineWidth: 0.7))
                }
                .buttonStyle(.plain)

                Button {
                    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !trimmed.isEmpty else { return }
                    dismiss()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
                        onSubmit(trimmed)
                    }
                } label: {
                    Text(confirmLabel)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .frame(height: 42)
                        .background(prefs.accentColor, in: RoundedRectangle(cornerRadius: prefs.smallRadius, style: .continuous))
                }
                .buttonStyle(.plain)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .padding(.top, 20)
        .padding(.bottom, 12)
        .background(Paper.backdrop.ignoresSafeArea())
        .presentationDetents([.height(210)])
        .presentationDragIndicator(.visible)
    }
}
