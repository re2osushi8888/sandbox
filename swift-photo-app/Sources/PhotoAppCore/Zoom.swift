/// 標準カメラアプリの表記での倍率（1.0 = メインカメラ）。
public enum Zoom {
  static func range(for side: CameraSide) -> ClosedRange<Double> {
    side == .front ? 1...2 : 0.5...5
  }

  /// ボタンで選べる倍率。背面は標準カメラアプリと同じ並びにする。前面はレンズがひとつなので等倍だけ。
  public static func stops(for side: CameraSide) -> [Double] {
    side == .front ? [1] : [0.5, 1, 2, 5]
  }

  /// 範囲内に収める。推奨の倍率の近くでは推奨に吸い付き、元に戻しやすくする。
  static func normalized(_ value: Double, recommended: Double, side: CameraSide) -> Double {
    let range = range(for: side)
    if abs(value / recommended - 1) < 0.03 { return recommended }
    return min(max(value, range.lowerBound), range.upperBound)
  }

  /// 今の倍率を表示するボタン。1.5 倍のように間の倍率は、ひとつ下のボタンが受け持つ。
  public static func activeStop(for value: Double, side: CameraSide) -> Double {
    let stops = stops(for: side)
    return stops.last { $0 <= rounded(value) } ?? stops[0]
  }

  public static func label(_ value: Double) -> String { number(value) + "×" }

  public static func number(_ value: Double) -> String {
    let tenths = Int((value * 10).rounded())
    return tenths % 10 == 0 ? "\(tenths / 10)" : "\(tenths / 10).\(tenths % 10)"
  }

  /// 表示に使う 0.1 刻みの倍率。
  private static func rounded(_ value: Double) -> Double { (value * 10).rounded() / 10 }
}

/// 「見た目の倍率」を AVCaptureDevice の videoZoomFactor に変換する。
///
/// 超広角を含む仮想カメラでは videoZoomFactor の 1.0 が「0.5×」を指すため、
/// `displayMultiplier`（iPhone 16 Pro の背面カメラでは 0.5）で割る必要がある。
public func deviceZoomFactor(
  display: Double, displayMultiplier: Double, supported: ClosedRange<Double>
) -> Double {
  let factor = displayMultiplier > 0 ? display / displayMultiplier : display
  return min(max(factor, supported.lowerBound), supported.upperBound)
}
