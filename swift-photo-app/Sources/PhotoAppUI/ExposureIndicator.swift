import PhotoAppCore
import SwiftUI

/// 画面の右端に出す明るさの目盛り。操作していないときは控えめに表示する。
struct ExposureIndicator: View {
  let exposure: Double
  let isAdjusting: Bool
  let change: (Double) -> Void

  private let height: CGFloat = 130

  var body: some View {
    ZStack {
      Capsule()
        .fill(Theme.line.opacity(0.6))
        .frame(width: 2, height: height)
      Image(systemName: "sun.max.fill")
        .font(.system(size: 17))
        .foregroundStyle(exposure == 0 ? Theme.line : Theme.accent)
        .frame(width: 28, height: 28)
        .background(Theme.night.opacity(0.55), in: Circle())
        .overlay(alignment: .trailing) {
          if isAdjusting {
            Text(Exposure.label(exposure))
              .font(.system(size: 14, weight: .bold).monospacedDigit())
              .fixedSize()
              .padding(.horizontal, 10)
              .frame(height: 28)
              // 白いお皿の上でも数字が読めるように、下地を暗くする。
              .background(Theme.night.opacity(0.5), in: Capsule())
              .glassCapsule()
              .padding(.trailing, 36)
          }
        }
        .offset(y: -exposure / Exposure.range.upperBound * height / 2)
    }
    .foregroundStyle(Theme.line)
    .frame(width: 28, height: height + 28)
    .shadow(color: .black.opacity(0.35), radius: 3)
    .opacity(isAdjusting || exposure != 0 ? 1 : 0.55)
    .animation(.easeOut(duration: 0.2), value: isAdjusting)
    .allowsHitTesting(false)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("明るさ")
    .accessibilityValue(Exposure.label(exposure))
    .accessibilityAdjustableAction { direction in
      switch direction {
      case .increment: change(exposure + 0.5)
      case .decrement: change(exposure - 0.5)
      @unknown default: break
      }
    }
  }
}
