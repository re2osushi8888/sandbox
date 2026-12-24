import SwiftUI

/// 上から「一言・3:4 の写真・操作」と並べる。写真には操作を重ねず、写る範囲を全部見せる。
/// 撮影画面と確認画面で写真の位置をそろえるため、両方で使う。
struct PhotoFrameLayout<Top: View, Photo: View, Bottom: View, Background: View>: View {
  @ViewBuilder let top: Top
  @ViewBuilder let photo: Photo
  @ViewBuilder let bottom: Bottom
  @ViewBuilder let background: Background

  var body: some View {
    VStack(spacing: 0) {
      top
        .frame(height: 48)
        .padding(.horizontal, 20)
      Color.clear
        .aspectRatio(3 / 4, contentMode: .fit)
        .overlay { photo }
        .clipShape(.rect(cornerRadius: 26))
        .shadow(color: .black.opacity(0.3), radius: 14, y: 4)
        .padding(.horizontal, 10)
        .layoutPriority(1)
      bottom
        // 親指が届きやすいように、操作は画面の下端に寄せる。
        .frame(maxHeight: .infinity, alignment: .bottom)
        .frame(minHeight: 176)
        .padding(.horizontal, 20)
    }
    .foregroundStyle(Theme.line)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background { background }
  }
}
