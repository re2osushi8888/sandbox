/// 標準カメラアプリの表記での倍率（1.0 = メインカメラ）。
public enum Zoom {
  static let range = 0.5...5.0
  /// ボタンを押すたびに切り替える倍率。
  static let steps = [1, 1.5, 2, 3]

  /// 範囲内に収める。推奨の倍率の近くでは推奨に吸い付き、元に戻しやすくする。
  static func normalized(_ value: Double, recommended: Double) -> Double {
    if abs(value / recommended - 1) < 0.03 { return recommended }
    return min(max(value, range.lowerBound), range.upperBound)
  }

  /// 今より大きい次の倍率。最後まで来たら最初に戻る。
  static func next(after value: Double) -> Double {
    steps.first { $0 > value + 0.05 } ?? steps[0]
  }

  public static func label(_ value: Double) -> String {
    let tenths = Int((value * 10).rounded())
    return tenths % 10 == 0 ? "\(tenths / 10)×" : "\(tenths / 10).\(tenths % 10)×"
  }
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
