import CoreGraphics

/// ピントと明るさを合わせる位置。座標は写真の幅と高さを1とした比。
public struct Focus: Equatable, Sendable {
  public let point: CGPoint
  /// ユーザーがタップして選んだか。選んだ場合は、写す場所が大きく変わるまで固定する。
  public let isChosen: Bool

  public init(point: CGPoint, isChosen: Bool) {
    self.point = point
    self.isChosen = isChosen
  }

  /// カメラに渡す座標。センサーは横向きなので、縦向きの写真の座標を90度回す。
  public var devicePoint: CGPoint {
    CGPoint(x: point.y, y: 1 - point.x)
  }
}
