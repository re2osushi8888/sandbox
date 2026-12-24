import CoreGraphics

/// 写真に重ねるアシスト線の種類。
public enum Guide: Equatable, Sendable {
  case thirds, cCurve, triangle, centered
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

  /// 構図によらず、いつも表示する三分割のグリッド線。
  public static func grid(in size: CGSize) -> CGPath {
    let path = CGMutablePath()
    for ratio in [1.0 / 3, 2.0 / 3] {
      path.move(to: CGPoint(x: ratio * size.width, y: 0))
      path.addLine(to: CGPoint(x: ratio * size.width, y: size.height))
      path.move(to: CGPoint(x: 0, y: ratio * size.height))
      path.addLine(to: CGPoint(x: size.width, y: ratio * size.height))
    }
    return path
  }

  /// 料理を合わせる形。写真の枠の大きさから計算し、点線で描く。
  public func outline(in size: CGSize) -> CGPath {
    let path = CGMutablePath()
    func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: x * size.width, y: y * size.height)
    }

    switch self {
    case .thirds:
      path.addCircle(center: point(subject.x, subject.y), radius: 0.24 * size.width)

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

    case .triangle:
      path.addLines(between: [point(0.5, 0.15), point(0.13, 0.8), point(0.87, 0.8)])
      path.closeSubpath()

    case .centered:
      path.addCircle(center: point(subject.x, subject.y), radius: 0.4 * size.width)
    }
    return path
  }
}

extension CGMutablePath {
  func addCircle(center: CGPoint, radius: CGFloat) {
    addEllipse(
      in: CGRect(x: center.x, y: center.y, width: 0, height: 0)
        .insetBy(dx: -radius, dy: -radius))
  }
}
