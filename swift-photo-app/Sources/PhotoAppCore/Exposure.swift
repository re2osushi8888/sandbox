import CoreGraphics

/// 明るさの補正（EV）。0 がカメラ任せの明るさで、1 上がるごとに光の量が2倍になる。
public enum Exposure {
  public static let range = -2.0...2.0
  /// 指を 1 EV 分動かすのに必要な距離（ポイント）。
  static let pointsPerStep = 120.0

  /// 0.1 刻みに丸めて範囲内に収める。0 の近くでは 0 に吸い付き、元の明るさに戻しやすくする。
  static func normalized(_ value: Double) -> Double {
    guard abs(value) >= 0.15 else { return 0 }
    return min(max((value * 10).rounded() / 10, range.lowerBound), range.upperBound)
  }

  /// `start` から縦に `translation` だけ指を動かしたときの明るさ。上に動かすと明るくなる。
  public static func dragged(from start: Double, translation: CGFloat) -> Double {
    normalized(start - Double(translation) / pointsPerStep)
  }

  public static func label(_ value: Double) -> String {
    guard value != 0 else { return "±0" }
    let tenths = Int((abs(value) * 10).rounded())
    return "\(value > 0 ? "+" : "−")\(tenths / 10).\(tenths % 10)"
  }
}
