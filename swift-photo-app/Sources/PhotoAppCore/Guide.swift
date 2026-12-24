import CoreGraphics

/// 画面に重ねるアシスト線の種類。
public enum Guide: Equatable, Sendable {
  case thirds, cCurve, triangle, centered
}

/// 描画に必要な線と、主役を置く点。
public struct GuideGeometry {
  public let lines: CGPath
  public let dots: [CGPoint]
}

extension Guide {
  /// 下の操作ボタンと重ならないように線を消し始める高さと、消えきる高さ（画面の高さに対する比）。
  public static let fadeStart = 0.675
  public static let fadeEnd = 0.695

  /// 画面サイズからアシスト線を計算する。撮影画面と確認画面で同じ結果を使う。
  public func geometry(in size: CGSize) -> GuideGeometry {
    let path = CGMutablePath()
    func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: x * size.width, y: y * size.height)
    }
    func line(_ from: CGPoint, _ to: CGPoint) {
      path.move(to: from)
      path.addLine(to: to)
    }

    switch self {
    case .thirds:
      for ratio in [1.0 / 3, 2.0 / 3] {
        line(point(ratio, 0), point(ratio, 1))
        line(point(0, ratio), point(1, ratio))
      }
      return GuideGeometry(lines: path, dots: [point(2.0 / 3, 1.0 / 3)])

    case .cCurve:
      // 右側が開いた楕円の弧。上の端から左を通って下の端まで描く。
      let center = point(0.571, 0.44)
      let radiusX = 0.541 * size.width
      let radiusY = 0.448 * size.width
      let start = -0.40 * Double.pi
      let end = -1.67 * Double.pi
      let steps = 96
      for step in 0...steps {
        let angle = start + (end - start) * Double(step) / Double(steps)
        let next = CGPoint(
          x: center.x + radiusX * cos(angle), y: center.y + radiusY * sin(angle))
        if step == 0 { path.move(to: next) } else { path.addLine(to: next) }
      }
      return GuideGeometry(lines: path, dots: [point(0.711, 0.436)])

    case .triangle:
      let corners = [point(0.5, 0.121), point(0.089, 0.54), point(0.915, 0.54)]
      path.addLines(between: corners)
      path.closeSubpath()
      return GuideGeometry(lines: path, dots: corners)

    case .centered:
      let center = point(0.5, 0.44)
      let radius = 0.4 * size.width
      path.addEllipse(
        in: CGRect(
          x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))
      return GuideGeometry(lines: path, dots: [center])
    }
  }
}
