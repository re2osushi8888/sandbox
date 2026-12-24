import CoreGraphics

/// 構図の作例1枚。`id` は同梱している写真のファイル名と同じ。
public struct Example: Identifiable, Equatable, Sendable {
  /// 写真の中で構図がどこにあるか。座標は写真の幅と高さを1とした比で、半径だけは幅に対する比。
  public enum Mark: Equatable, Sendable {
    case circle(center: CGPoint, radius: CGFloat)
    case curve(center: CGPoint, radius: CGFloat, opensLeft: Bool)
    case triangle(CGPoint, CGPoint, CGPoint)
  }

  public let id: String
  public let caption: String
  public let mark: Mark
}

extension Example.Mark {
  /// 料理が沿っている形。撮影画面と同じく点線で描く。
  public func outline(in size: CGSize) -> CGPath {
    func scaled(_ point: CGPoint) -> CGPoint {
      CGPoint(x: point.x * size.width, y: point.y * size.height)
    }
    let path = CGMutablePath()

    switch self {
    case .circle(let center, let radius):
      path.addCircle(center: scaled(center), radius: radius * size.width)

    case .curve(let center, let radius, let opensLeft):
      let middle = opensLeft ? 0 : CGFloat.pi
      path.addArc(
        center: scaled(center), radius: radius * size.width,
        startAngle: middle - 1.9, endAngle: middle + 1.9, clockwise: false)

    case .triangle(let top, let left, let right):
      path.addLines(between: [top, left, right].map(scaled))
      path.closeSubpath()
    }
    return path
  }
}

extension CompositionPreset {
  public var examples: [Example] {
    switch id {
    case .thirds:
      [
        Example(
          id: "thirds-window", caption: "窓の光を広く入れて、器は右下に",
          mark: .circle(center: CGPoint(x: 0.665, y: 0.68), radius: 0.24)),
        Example(
          id: "thirds-breakfast", caption: "手前のお皿を左下に。奥は余白でゆったり",
          mark: .circle(center: CGPoint(x: 0.32, y: 0.655), radius: 0.32)),
        Example(
          id: "thirds-coffee", caption: "カップを右下、花を左に置いてバランスよく",
          mark: .circle(center: CGPoint(x: 0.68, y: 0.76), radius: 0.3)),
        Example(
          id: "thirds-cake", caption: "主役のケーキを右下に、飲みものは奥でぼかす",
          mark: .circle(center: CGPoint(x: 0.66, y: 0.58), radius: 0.34)),
      ]
    case .cCurve:
      [
        Example(
          id: "curve-salad", caption: "お皿の右側を思いきって切る",
          mark: .curve(
            center: CGPoint(x: 0.757, y: 0.49), radius: 0.647, opensLeft: false)),
        Example(
          id: "curve-soup", caption: "小さな器は、ふちの丸みを大きく見せる",
          mark: .curve(
            center: CGPoint(x: 0.665, y: 0.5), radius: 0.535, opensLeft: false)),
        Example(
          id: "curve-farfalle", caption: "近づいて、左に余白を残す",
          mark: .curve(
            center: CGPoint(x: 0.995, y: 0.45), radius: 0.87, opensLeft: false)),
        Example(
          id: "curve-tagliatelle", caption: "向きを逆にした「C」もきれい",
          mark: .curve(
            center: CGPoint(x: -0.08, y: 0.41), radius: 0.93, opensLeft: true)),
      ]
    case .triangle:
      [
        Example(
          id: "triangle-pasta", caption: "3つのお皿を三角に並べる",
          mark: .triangle(
            CGPoint(x: 0.365, y: 0.305), CGPoint(x: 0.41, y: 0.727), CGPoint(x: 0.785, y: 0.57))),
        Example(
          id: "triangle-cupcake", caption: "高さのある主役と、手前の果物で三角に",
          mark: .triangle(
            CGPoint(x: 0.45, y: 0.14), CGPoint(x: 0.26, y: 0.67), CGPoint(x: 0.9, y: 0.69))),
        Example(
          id: "triangle-burger", caption: "低い位置から、山の形に見せる",
          mark: .triangle(
            CGPoint(x: 0.5, y: 0.13), CGPoint(x: 0.1, y: 0.73), CGPoint(x: 0.9, y: 0.73))),
        Example(
          id: "triangle-cake", caption: "飾りの花を結ぶと三角になる",
          mark: .triangle(
            CGPoint(x: 0.37, y: 0.19), CGPoint(x: 0.17, y: 0.82), CGPoint(x: 0.84, y: 0.8))),
      ]
    case .centered:
      [
        Example(
          id: "center-salad", caption: "真上から、器の丸をそのまま見せる",
          mark: .circle(center: CGPoint(x: 0.505, y: 0.503), radius: 0.475)),
        Example(
          id: "center-pasta", caption: "まわりに小物を少しだけ散らす",
          mark: .circle(center: CGPoint(x: 0.545, y: 0.52), radius: 0.37)),
        Example(
          id: "center-coffee", caption: "余白を広く取ると、静かな一枚に",
          mark: .circle(center: CGPoint(x: 0.5, y: 0.49), radius: 0.28)),
      ]
    }
  }
}
