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
