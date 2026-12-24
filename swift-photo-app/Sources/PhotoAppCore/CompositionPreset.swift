/// 構図ごとの「良い設定」とアシスト線のセット。構図を増やすときはデータを足すだけでよい。
public struct CompositionPreset: Identifiable, Equatable, Sendable {
  public enum ID: String, CaseIterable, Sendable {
    case thirds, cCurve, triangle, centered
  }

  public let id: ID
  public let name: String
  public let guide: Guide
  /// 標準カメラアプリの表記での倍率（1.0 = メインカメラ）。
  public let zoom: Double
  public let hint: String

  public var zoomLabel: String {
    zoom == zoom.rounded() ? "\(Int(zoom))×" : "\(zoom)×"
  }
}

extension CompositionPreset {
  /// 料理モードの構図。並び順がそのまま画面のタブと横スライドの順番になる。
  public static let food: [CompositionPreset] = [thirds, cCurve, triangle, centered]

  public static let thirds = CompositionPreset(
    id: .thirds, name: "三分割", guide: .thirds, zoom: 1, hint: "主役を赤い点に合わせて")
  public static let cCurve = CompositionPreset(
    id: .cCurve, name: "C構図", guide: .cCurve, zoom: 2, hint: "お皿を「C」の線に沿わせて")
  public static let triangle = CompositionPreset(
    id: .triangle, name: "三角構図", guide: .triangle, zoom: 2, hint: "3つの点に高さと品数をのせて")
  public static let centered = CompositionPreset(
    id: .centered, name: "日の丸", guide: .centered, zoom: 2, hint: "お皿を円のまんなかに")

  public static func food(_ id: ID) -> CompositionPreset {
    food.first { $0.id == id } ?? cCurve
  }

  /// 横スライドで移動する先。端ではそれ以上動かない。
  public func neighbor(_ direction: SlideDirection) -> CompositionPreset {
    guard let index = Self.food.firstIndex(of: self) else { return self }
    let target = index + (direction == .next ? 1 : -1)
    return Self.food.indices.contains(target) ? Self.food[target] : self
  }
}

public enum SlideDirection: Sendable {
  case previous, next
}
