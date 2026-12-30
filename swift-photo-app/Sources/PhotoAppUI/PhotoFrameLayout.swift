import PhotoAppCore
import SwiftUI

/// 写真を画面の上部に左右いっぱいで置き、操作を下の帯にまとめる。
/// 撮影画面と確認画面で写真の位置をそろえるため、両方で使う。
struct PhotoFrameLayout<Photo: View, Bottom: View, Background: View>: View {
  @ViewBuilder let photo: Photo
  @ViewBuilder let bottom: Bottom
  @ViewBuilder let background: Background

  var body: some View {
    VStack(spacing: 0) {
      Color.clear
        .aspectRatio(PhotoFrame.aspect, contentMode: .fit)
        .overlay { photo }
        .clipped()
        .layoutPriority(1)
      bottom
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
    }
    .foregroundStyle(Theme.line)
    .background { background }
  }
}
