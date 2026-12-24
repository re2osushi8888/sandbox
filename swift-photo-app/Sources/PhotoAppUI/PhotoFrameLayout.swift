import SwiftUI

/// 上から「一言・3:4 の写真・操作」と並べる。写真には操作を重ねず、写る範囲を全部見せる。
/// 撮影画面と確認画面で写真の位置をそろえるため、両方で使う。
struct PhotoFrameLayout<Top: View, Photo: View, Bottom: View>: View {
  @ViewBuilder let top: Top
  @ViewBuilder let photo: Photo
  @ViewBuilder let bottom: Bottom

  var body: some View {
    VStack(spacing: 0) {
      top
        .frame(height: 48)
        .padding(.horizontal, 18)
      Color.clear
        .aspectRatio(3 / 4, contentMode: .fit)
        .overlay { photo }
        .clipped()
        .layoutPriority(1)
      bottom
        .frame(maxHeight: .infinity)
        .frame(minHeight: 176)
        .padding(.horizontal, 18)
    }
    .foregroundStyle(Theme.line)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Theme.night)
  }
}
