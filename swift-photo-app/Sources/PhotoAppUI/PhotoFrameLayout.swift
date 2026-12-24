import PhotoAppCore
import SwiftUI

/// 写真を画面の上端から左右いっぱいに敷き、操作を下の帯にまとめる。
/// 撮影画面と確認画面で写真の位置をそろえるため、両方で使う。
struct PhotoFrameLayout<Top: View, Photo: View, Bottom: View, Background: View>: View {
  /// 写真の上端に重ねる短い一言。
  @ViewBuilder let top: Top
  @ViewBuilder let photo: Photo
  @ViewBuilder let bottom: Bottom
  @ViewBuilder let background: Background

  var body: some View {
    GeometryReader { proxy in
      VStack(spacing: 0) {
        Color.clear
          .aspectRatio(PhotoFrame.aspect, contentMode: .fit)
          .overlay { photo }
          .overlay(alignment: .top) {
            top
              .padding(.horizontal, 14)
              .padding(.top, proxy.safeAreaInsets.top + 2)
          }
          .clipShape(.rect(bottomLeadingRadius: 24, bottomTrailingRadius: 24))
          .layoutPriority(1)
        bottom
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
          .frame(minHeight: 120)
      }
      .ignoresSafeArea(edges: .top)
    }
    .foregroundStyle(Theme.line)
    .background { background }
  }
}
