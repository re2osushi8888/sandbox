/// 料理のタイプごとの「良い設定」とアシスト線のセット。増やすときはデータを足すだけでよい。
public struct CompositionPreset: Identifiable, Equatable, Sendable {
  public enum ID: String, CaseIterable, Sendable {
    case cCurve, triangle, centered, drink, long, closeup, thirds
  }

  public let id: ID
  /// 選ぶときの名前。構図を知らなくても、目の前の料理から選べる言葉にする。
  public let name: String
  /// 構図の正式な名前。作例やコツの中で紹介する。
  public let technique: String
  public let guide: Guide
  /// 標準カメラアプリの表記での倍率（1.0 = メインカメラ）。
  public let zoom: Double
  public let hint: String

  public var zoomLabel: String {
    zoom == zoom.rounded() ? "\(Int(zoom))×" : "\(zoom)×"
  }
}

extension CompositionPreset {
  /// 料理モードの選択肢。並び順がそのまま画面の並びと横スライドの順番になる。
  public static let food: [CompositionPreset] = [
    cCurve, triangle, centered, drink, long, closeup, thirds,
  ]

  public static let cCurve = CompositionPreset(
    id: .cCurve, name: "丸いお皿", technique: "C構図", guide: .cCurve, zoom: 1.5,
    hint: "お皿のふちを点線に合わせる")
  public static let triangle = CompositionPreset(
    id: .triangle, name: "高さ・品数", technique: "三角構図", guide: .triangle, zoom: 1.5,
    hint: "いちばん高いものを三角のてっぺんに")
  public static let centered = CompositionPreset(
    id: .centered, name: "真上から", technique: "日の丸構図", guide: .centered, zoom: 1.5,
    hint: "真上から、お皿を点線の円に入れる")
  public static let drink = CompositionPreset(
    id: .drink, name: "ドリンク", technique: "余白構図", guide: .drink, zoom: 1.5,
    hint: "グラスを点線に合わせて、上をあける")
  public static let long = CompositionPreset(
    id: .long, name: "長いもの", technique: "対角線構図", guide: .diagonal, zoom: 1.5,
    hint: "長い料理を点線に沿って斜めに置く")
  public static let closeup = CompositionPreset(
    id: .closeup, name: "アップ", technique: "クローズアップ", guide: .closeup, zoom: 2,
    hint: "点線からはみ出すまで近づく")
  public static let thirds = CompositionPreset(
    id: .thirds, name: "テーブル全体", technique: "三分割構図", guide: .thirds, zoom: 1,
    hint: "主役の料理を点線の円に入れる")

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
