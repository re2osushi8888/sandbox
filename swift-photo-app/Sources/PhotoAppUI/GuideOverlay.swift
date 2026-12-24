import PhotoAppCore
import SwiftUI

/// アシスト線と、主役を置く点を描く。
struct GuideDrawing: View {
  var color = Theme.line
  var lineWidth: CGFloat = 3
  var dotRadius: CGFloat = 11
  let geometry: (CGSize) -> GuideGeometry

  var body: some View {
    Canvas { context, size in
      let geometry = geometry(size)
      context.addFilter(.shadow(color: .black.opacity(0.25), radius: 3))
      context.stroke(
        Path(geometry.lines), with: .color(color),
        style: StrokeStyle(lineWidth: lineWidth, lineCap: .round, lineJoin: .round))
      for dot in geometry.dots {
        let box = CGRect(origin: dot, size: .zero).insetBy(dx: -dotRadius, dy: -dotRadius)
        context.fill(Path(ellipseIn: box), with: .color(Theme.accent))
      }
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
    GuideDrawing(lineWidth: lineWidth) { guide.geometry(in: $0) }
      // 下の操作ボタンと重ならないように、線を途中で消す。
      .mask {
        LinearGradient(
          stops: [
            .init(color: .black, location: Guide.fadeStart),
            .init(color: .clear, location: Guide.fadeEnd),
          ],
          startPoint: .top, endPoint: .bottom)
      }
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
      var dots: [CGPoint] = []

      switch id {
      case .ramen, .cCurve:
        lines.addArc(
          center: CGPoint(x: 38, y: 30), radius: 28, startAngle: .degrees(-50),
          endAngle: .degrees(50), clockwise: true)
        dots = [CGPoint(x: 52, y: 30)]
      case .triangle:
        dots = [CGPoint(x: 38, y: 8), CGPoint(x: 14, y: 50), CGPoint(x: 62, y: 50)]
        lines.addLines(dots)
        lines.closeSubpath()
      case .windowLight:
        for offset in [0.0, 9, 18] {
          lines.move(to: CGPoint(x: 2 + offset, y: 12 - offset / 3))
          lines.addLine(to: CGPoint(x: 26 + offset, y: 32 - offset / 3))
        }
        lines.addArc(
          center: CGPoint(x: 46, y: 34), radius: 21, startAngle: .degrees(0),
          endAngle: .degrees(170), clockwise: false)
        dots = [CGPoint(x: 46, y: 38)]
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
        dots = [CGPoint(x: 19, y: 16), CGPoint(x: 58, y: 43)]
      }

      context.stroke(
        lines, with: .color(Theme.sketch),
        style: StrokeStyle(lineWidth: 1.4, lineCap: .round, lineJoin: .round))
      for dot in dots {
        let box = CGRect(x: dot.x, y: dot.y, width: 0, height: 0).insetBy(dx: -4, dy: -4)
        context.fill(Path(ellipseIn: box), with: .color(Theme.accent))
      }
    }
    .accessibilityHidden(true)
  }
}
