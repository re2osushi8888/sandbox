import CoreGraphics

/// 影から光の向きを読む練習の写真1枚。座標は写真の幅と高さを1とした比。
public struct LightExample: Identifiable, Equatable, Sendable {
  /// 光が進む向き。`from` が光の来る側。
  public struct Ray: Equatable, Sendable {
    public let from: CGPoint
    public let to: CGPoint
  }

  /// 同梱している写真のファイル名。
  public let id: String
  /// 影のある場所。はじめから点線で囲んでおく。
  public let shadow: Example.Mark
  /// 影がどこにあるか。答えを見る前に出す。
  public let hint: String
  public let ray: Ray
  /// 光がどこから来て、どう写るか。
  public let answer: String
}

extension LightExample.Ray {
  /// 矢印の形。先端の羽は、軸に対して左右対称に開く。
  public func arrow(in size: CGSize) -> CGPath {
    let start = CGPoint(x: from.x * size.width, y: from.y * size.height)
    let end = CGPoint(x: to.x * size.width, y: to.y * size.height)
    let angle = atan2(end.y - start.y, end.x - start.x)
    let head = size.width * 0.075
    func wing(_ offset: CGFloat) -> CGPoint {
      CGPoint(
        x: end.x - head * cos(angle + offset), y: end.y - head * sin(angle + offset))
    }

    let path = CGMutablePath()
    path.addLines(between: [start, end])
    path.addLines(between: [wing(0.6), end, wing(-0.6)])
    return path
  }
}

extension LightExample {
  /// 見分けやすい順に並べる。
  static let food: [LightExample] = [
    LightExample(
      id: "light-cup",
      shadow: .box(
        center: CGPoint(x: 0.755, y: 0.63), size: CGSize(width: 0.5, height: 0.2), degrees: 9),
      hint: "影は、カップの右へ長くのびています。",
      ray: Ray(from: CGPoint(x: 0.1, y: 0.25), to: CGPoint(x: 0.26, y: 0.39)),
      answer: "光は左から来ています。横からの光は、丸みがはっきり出ます。"),
    LightExample(
      id: "light-latte",
      shadow: .line([
        CGPoint(x: 0.79, y: 0.337), CGPoint(x: 0.89, y: 0.38), CGPoint(x: 0.96, y: 0.46),
        CGPoint(x: 0.98, y: 0.6), CGPoint(x: 0.97, y: 0.78), CGPoint(x: 0.84, y: 0.82),
        CGPoint(x: 0.7, y: 0.85), CGPoint(x: 0.58, y: 0.84), CGPoint(x: 0.48, y: 0.806),
        CGPoint(x: 0.62, y: 0.8), CGPoint(x: 0.74, y: 0.73), CGPoint(x: 0.83, y: 0.63),
        CGPoint(x: 0.875, y: 0.52), CGPoint(x: 0.86, y: 0.43), CGPoint(x: 0.79, y: 0.337),
      ]),
      hint: "影は、お皿の右下に落ちています。",
      ray: Ray(from: CGPoint(x: 0.1, y: 0.1), to: CGPoint(x: 0.28, y: 0.26)),
      answer: "光は左上から来ています。日差しが強いと、影が濃くくっきり出ます。"),
    LightExample(
      id: "thirds-window",
      shadow: .box(
        center: CGPoint(x: 0.67, y: 0.71), size: CGSize(width: 0.42, height: 0.17), degrees: 0),
      hint: "影は、器の手前側にあります。",
      ray: Ray(from: CGPoint(x: 0.55, y: 0.13), to: CGPoint(x: 0.64, y: 0.48)),
      answer: "光は奥の窓から来ています。手前が暗くなりやすいので、明るさを少し上げます。"),
  ]

  static let person: [LightExample] = [
    LightExample(
      id: "person-cafe-window",
      shadow: .line([
        CGPoint(x: 0.383, y: 0.417), CGPoint(x: 0.422, y: 0.383), CGPoint(x: 0.45, y: 0.442),
        CGPoint(x: 0.522, y: 0.479), CGPoint(x: 0.506, y: 0.533), CGPoint(x: 0.461, y: 0.571),
        CGPoint(x: 0.394, y: 0.525), CGPoint(x: 0.372, y: 0.475), CGPoint(x: 0.383, y: 0.417),
      ]),
      hint: "影は、写真の左側のほおから首にあります。",
      ray: Ray(from: CGPoint(x: 0.88, y: 0.2), to: CGPoint(x: 0.64, y: 0.33)),
      answer: "光は右から来ています。顔を光のほうへ向けると、表情が明るく写ります。")
  ]
}
