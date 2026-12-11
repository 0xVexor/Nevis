import SwiftUI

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
