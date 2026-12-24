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

  /// カメラに渡す座標。枠の左右で切り落とした分を足してから、横向きのセンサーに合わせて90度回す。
  public var devicePoint: CGPoint {
    let x = 0.5 + (point.x - 0.5) * PhotoFrame.aspect / PhotoFrame.sensorAspect
    return CGPoint(x: point.y, y: 1 - x)
  }
}
