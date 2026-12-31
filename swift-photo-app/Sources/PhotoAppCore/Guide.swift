import CoreGraphics

/// 写真の枠。センサーが写すとおりの縦 3:4（4:3 の写真）。
public enum PhotoFrame {
  public static let aspect: CGFloat = 3.0 / 4
}

/// 写真に重ねるアシスト線の種類。
public enum Guide: Equatable, Sendable {
  case thirds, cCurve, triangle, centered, drink, diagonal, closeup
  // 人物
  case cafe, fullBody, withView, faceCloseup, profile, selfie, groupSelfie, viewSelfie
  // 風景
  case horizon, road, reflection, building, foreground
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
    case .cafe: CGPoint(x: 0.5, y: 0.36)
    case .fullBody: CGPoint(x: 0.5, y: 0.35)
    case .withView: CGPoint(x: 0.667, y: 0.5)
    case .faceCloseup: CGPoint(x: 0.5, y: 0.45)
    case .profile: CGPoint(x: 0.33, y: 0.4)
    case .selfie: CGPoint(x: 0.5, y: 0.4)
    case .groupSelfie: CGPoint(x: 0.5, y: 0.42)
    case .viewSelfie: CGPoint(x: 0.3, y: 0.42)
    case .horizon: CGPoint(x: 0.5, y: 0.6)
    case .road: CGPoint(x: 0.5, y: 0.45)
    case .reflection: CGPoint(x: 0.5, y: 0.42)
    case .building: CGPoint(x: 0.5, y: 0.5)
    case .foreground: CGPoint(x: 0.5, y: 0.8)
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

    case .cafe:
      path.addCircle(center: point(0.5, 0.36), radius: 0.17 * size.width)

    case .fullBody:
      path.addUprightBox(center: point(0.5, 0.56), width: 0.42, height: 1.05, in: size)

    case .withView:
      path.addUprightBox(center: point(0.667, 0.64), width: 0.26, height: 0.62, in: size)

    case .faceCloseup:
      path.addCircle(center: point(0.5, 0.45), radius: 0.36 * size.width)

    case .profile:
      path.addCircle(center: point(0.33, 0.4), radius: 0.2 * size.width)

    // 腕をのばした距離で、顔がちょうど収まる大きさ。
    case .selfie:
      path.addCircle(center: point(0.5, 0.4), radius: 0.22 * size.width)

    case .groupSelfie:
      path.addUprightBox(center: point(0.5, 0.42), width: 0.84, height: 0.62, in: size)

    case .viewSelfie:
      path.addCircle(center: point(0.3, 0.42), radius: 0.2 * size.width)

    case .horizon:
      path.addLines(between: [point(0, 2.0 / 3), point(1, 2.0 / 3)])

    case .road:
      path.addLines(between: [point(0, 1), point(0.5, 0.42), point(1, 1)])

    case .reflection:
      path.addLines(between: [point(0, 0.5), point(1, 0.5)])

    case .building:
      path.addUprightBox(center: point(0.5, 0.5), width: 0.7, height: 1.05, in: size)

    case .foreground:
      path.addUprightBox(center: point(0.5, 0.84), width: 0.9, height: 0.36, in: size)
    }
    return path
  }
}

extension Guide {
  /// 撮った写真に重ねる線。前面カメラの画面は鏡の向きだが、写真は反転しないので、左右を入れ替える。
  public func outline(in size: CGSize, side: CameraSide) -> CGPath {
    let path = outline(in: size)
    guard side == .front else { return path }
    let flipped = CGMutablePath()
    flipped.addPath(
      path, transform: CGAffineTransform(a: -1, b: 0, c: 0, d: 1, tx: size.width, ty: 0))
    return flipped
  }
}

extension CGMutablePath {
  func addCircle(center: CGPoint, radius: CGFloat) {
    addEllipse(
      in: CGRect(x: center.x, y: center.y, width: 0, height: 0)
        .insetBy(dx: -radius, dy: -radius))
  }

  /// 傾けない長方形を加える。大きさは幅も高さも写真の幅に対する比。
  func addUprightBox(center: CGPoint, width: CGFloat, height: CGFloat, in size: CGSize) {
    addTiltedBox(
      center: center, size: CGSize(width: width * size.width, height: height * size.width),
      degrees: 0)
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
