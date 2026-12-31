import CoreGraphics

/// ピントと明るさを合わせる位置。座標は写真の枠の幅と高さを1とした比。
public struct Focus: Equatable, Sendable {
  public let point: CGPoint
  /// ユーザーがタップして選んだか。選んだ場合は、写す場所が大きく変わるまで固定する。
  public let isChosen: Bool

  public init(point: CGPoint, isChosen: Bool) {
    self.point = point
    self.isChosen = isChosen
  }

  /// カメラに渡す座標。横向きのセンサーに合わせて90度回す。
  /// 前面のカメラは鏡のように左右を逆に見せているので、横の向きが背面と逆になる。
  public func devicePoint(for side: CameraSide) -> CGPoint {
    CGPoint(x: point.y, y: side == .front ? point.x : 1 - point.x)
  }
}
