import PhotoAppCore
import SwiftUI

/// いつも出すグリッド線と、料理を合わせる形の点線を描く。
struct GuideDrawing: View {
  var color = Theme.line
  var lineWidth: CGFloat = 3
  var showsOutline = true
  let outline: (CGSize) -> CGPath

  var body: some View {
    Canvas { context, size in
      context.addFilter(.shadow(color: .black.opacity(0.35), radius: 2))
      context.stroke(
        Path(Guide.grid(in: size)), with: .color(Theme.line.opacity(0.8)), lineWidth: 1)
      guard showsOutline else { return }
      context.stroke(
        Path(outline(size)), with: .color(color),
        style: StrokeStyle(
          lineWidth: lineWidth, lineCap: .round, lineJoin: .round,
          dash: [lineWidth * 3, lineWidth * 3]))
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}

/// 撮影画面と確認画面で、写真の上に重ねるアシスト線。
struct GuideOverlay: View, Equatable {
  let guide: Guide
  var lineWidth: CGFloat = 3
  var showsOutline = true
  /// 撮った写真に重ねるときの、写した側。前面は写真が鏡の向きではないので、線を反転する。
  var side = CameraSide.back

  var body: some View {
    GuideDrawing(lineWidth: lineWidth, showsOutline: showsOutline) {
      guide.outline(in: $0, side: side)
    }
  }
}
