import SwiftUI

extension View {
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
