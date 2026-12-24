import CoreGraphics

/// 写真に重ねるアシスト線の種類。
public enum Guide: Equatable, Sendable {
  case thirds, cCurve, triangle, centered
}

/// 描画に必要な線と、主役を置く点。
public struct GuideGeometry {
  public let lines: CGPath
  public let dots: [CGPoint]
}

extension Guide {
  /// 主役が来るはずの位置（写真の幅と高さを1とした比）。何もしなくてもここにピントを合わせる。
  public var subject: CGPoint {
    switch self {
    case .thirds: CGPoint(x: 2.0 / 3, y: 2.0 / 3)
    case .cCurve: CGPoint(x: 0.68, y: 0.5)
    // 頂点は背景にかかりやすいので、三角形の中ほどにする。
    case .triangle: CGPoint(x: 0.5, y: 0.55)
    case .centered: CGPoint(x: 0.5, y: 0.5)
    }
  }

  /// 写真の枠の大きさからアシスト線を計算する。撮影画面と確認画面で同じ結果を使う。
  public func geometry(in size: CGSize) -> GuideGeometry {
    let path = CGMutablePath()
    func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: x * size.width, y: y * size.height)
    }
    func line(_ from: CGPoint, _ to: CGPoint) {
      path.move(to: from)
      path.addLine(to: to)
    }
    let subject = point(subject.x, subject.y)

    switch self {
    case .thirds:
      for ratio in [1.0 / 3, 2.0 / 3] {
        line(point(ratio, 0), point(ratio, 1))
        line(point(0, ratio), point(1, ratio))
      }
      return GuideGeometry(lines: path, dots: [subject])

    case .cCurve:
      // 右側が開いた楕円の弧。上の端から左を通って下の端まで描く。
      let center = point(0.6, 0.5)
      let radiusX = 0.55 * size.width
      let radiusY = 0.5 * size.width
      let start = -0.40 * Double.pi
      let end = -1.60 * Double.pi
      let steps = 96
      for step in 0...steps {
        let angle = start + (end - start) * Double(step) / Double(steps)
        let next = CGPoint(
          x: center.x + radiusX * cos(angle), y: center.y + radiusY * sin(angle))
        if step == 0 { path.move(to: next) } else { path.addLine(to: next) }
      }
      return GuideGeometry(lines: path, dots: [subject])

    case .triangle:
      let corners = [point(0.5, 0.15), point(0.13, 0.8), point(0.87, 0.8)]
      path.addLines(between: corners)
      path.closeSubpath()
      return GuideGeometry(lines: path, dots: corners)

    case .centered:
      let radius = 0.4 * size.width
      path.addEllipse(
        in: CGRect(
          x: subject.x - radius, y: subject.y - radius, width: radius * 2, height: radius * 2))
      return GuideGeometry(lines: path, dots: [subject])
    }
  }
}
