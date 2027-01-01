import SwiftUI

/// 「設定」の文字の大きさに合わせて伸び縮みする文字。読むためのシートで使う。
private struct ScaledFont: ViewModifier {
  @ScaledMetric private var size: CGFloat
  private let weight: Font.Weight

  init(size: CGFloat, weight: Font.Weight) {
    _size = ScaledMetric(wrappedValue: size, relativeTo: .body)
    self.weight = weight
  }

  func body(content: Content) -> some View {
    content.font(.system(size: size, weight: weight))
  }
}

extension View {
  /// `size` は、文字の大きさが標準のときのポイント数。
  func scaledFont(_ size: CGFloat, _ weight: Font.Weight = .regular) -> some View {
    modifier(ScaledFont(size: size, weight: weight))
  }

  /// 下から出る、クリーム色のシート。作例、撮り方の説明、コツで見た目と高さをそろえる。
  func creamSheet() -> some View {
    foregroundStyle(Theme.ink)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(Theme.cream)
      .environment(\.colorScheme, .light)
      .presentationDetents([.fraction(0.78), .large])
      .presentationDragIndicator(.visible)
      .presentationCornerRadius(30)
      .presentationBackground(Theme.cream)
  }
}
