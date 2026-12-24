import CoreGraphics

/// 写真の枠。縦 9:16 で、センサーが写す 3:4 の左右を同じだけ切り落とした範囲。
public enum PhotoFrame {
  public static let aspect: CGFloat = 9.0 / 16
  static let sensorAspect: CGFloat = 3.0 / 4
}

/// 写真に重ねるアシスト線の種類。
public enum Guide: Equatable, Sendable {
  case thirds, cCurve, triangle, centered, drink, diagonal, closeup
}

extension Guide {
  /// 主役が来るはずの位置（写真の幅と高さを1とした比）。何もしなくてもここにピントを合わせる。
  public var subject: CGPoint {
    switch self {
    case .thirds: CGPoint(x: 2.0 / 3, y: 2.0 / 3)
    case .cCurve: CGPoint(x: 0.68, y: 0.52)
    // 頂点は背景にかかりやすいので、三角形の中ほどにする。
    case .triangle: CGPoint(x: 0.5, y: 0.55)
    case .drink: CGPoint(x: 0.5, y: 0.6)
    case .centered, .diagonal, .closeup: CGPoint(x: 0.5, y: 0.52)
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
      let center = point(0.6, 0.52)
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
      path.addLines(between: [point(0.5, 0.25), point(0.1, 0.74), point(0.9, 0.74)])
      path.closeSubpath()

    case .centered:
      path.addCircle(center: point(subject.x, subject.y), radius: 0.42 * size.width)

    case .drink:
      path.addTiltedBox(
        center: point(subject.x, subject.y),
        size: CGSize(width: 0.44 * size.width, height: 0.72 * size.width), degrees: 0)

    case .diagonal:
      path.addTiltedBox(
        center: point(subject.x, subject.y),
        size: CGSize(width: 1.05 * size.width, height: 0.42 * size.width), degrees: -50)

    case .closeup:
      path.addTiltedBox(
        center: point(subject.x, subject.y),
        size: CGSize(width: 0.8 * size.width, height: 1.1 * size.width), degrees: 0)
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

  /// 角を丸めた長方形を、時計回りに傾けて加える。
  func addTiltedBox(center: CGPoint, size: CGSize, degrees: CGFloat) {
    let radius = min(size.width, size.height) * 0.2
    addRoundedRect(
      in: CGRect(origin: .zero, size: size).offsetBy(dx: -size.width / 2, dy: -size.height / 2),
      cornerWidth: radius, cornerHeight: radius,
      transform: CGAffineTransform(translationX: center.x, y: center.y)
        .rotated(by: degrees * .pi / 180))
  }
}
