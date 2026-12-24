import PhotoAppCore
import SwiftUI

/// いつも出すグリッド線と、料理を合わせる形の点線を描く。
struct GuideDrawing: View {
  var color = Theme.line
  var lineWidth: CGFloat = 3
  let outline: (CGSize) -> CGPath

  var body: some View {
    Canvas { context, size in
      context.addFilter(.shadow(color: .black.opacity(0.35), radius: 2))
      context.stroke(
        Path(Guide.grid(in: size)), with: .color(Theme.line.opacity(0.8)), lineWidth: 1)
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
struct GuideOverlay: View {
  let guide: Guide
  var lineWidth: CGFloat = 3

  var body: some View {
    GuideDrawing(lineWidth: lineWidth) { guide.outline(in: $0) }
  }
}

/// コラム一覧に添える小さな図。
struct ArticleSketch: View {
  let id: Article.ID

  var body: some View {
    Canvas { context, size in
      // 80 × 60 の座標で描き、実際の大きさに合わせる。
      context.scaleBy(x: size.width / 80, y: size.height / 60)
      var lines = Path()

      switch id {
      case .ramen, .cCurve:
        lines.addArc(
          center: CGPoint(x: 38, y: 30), radius: 28, startAngle: .degrees(-50),
          endAngle: .degrees(50), clockwise: true)
      case .triangle:
        lines.addLines([
          CGPoint(x: 38, y: 8), CGPoint(x: 14, y: 50), CGPoint(x: 62, y: 50),
        ])
        lines.closeSubpath()
      case .windowLight:
        for offset in [0.0, 9, 18] {
          lines.move(to: CGPoint(x: 2 + offset, y: 12 - offset / 3))
          lines.addLine(to: CGPoint(x: 26 + offset, y: 32 - offset / 3))
        }
        lines.addArc(
          center: CGPoint(x: 46, y: 34), radius: 21, startAngle: .degrees(0),
          endAngle: .degrees(170), clockwise: false)
      case .angles:
        lines.addRoundedRect(
          in: CGRect(x: 6, y: 4, width: 26, height: 24), cornerSize: CGSize(width: 3, height: 3))
        lines.move(to: CGPoint(x: 58, y: 8))
        lines.addLine(to: CGPoint(x: 18, y: 54))
        lines.addLines([
          CGPoint(x: 48, y: 34), CGPoint(x: 68, y: 34), CGPoint(x: 76, y: 52),
          CGPoint(x: 40, y: 52),
        ])
        lines.closeSubpath()
      }

      context.stroke(
        lines, with: .color(Theme.sketch),
        style: StrokeStyle(lineWidth: 1.4, lineCap: .round, lineJoin: .round))
    }
    .accessibilityHidden(true)
  }
}
