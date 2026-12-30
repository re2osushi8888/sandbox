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
  /// 推奨の倍率。選んだときにこの倍率になり、そのあとは自由に変えられる。
  public let zoom: Double
  public let hint: String
  /// この撮り方で、写真がどう見えるか。
  public let effect: String
  /// 向いている主役。目の前の料理と見比べて選べるように、料理の名前で書く。
  public let subjects: String
  /// 撮るときの手順。
  public let steps: [String]
}

extension CompositionPreset {
  /// 料理モードの選択肢。並び順がそのまま画面の並びと横スライドの順番になる。
  public static let food: [CompositionPreset] = [
    cCurve, triangle, centered, drink, long, closeup, thirds,
  ]

  public static let cCurve = CompositionPreset(
    id: .cCurve, name: "丸いお皿", technique: "C構図", guide: .cCurve, zoom: 1.5,
    hint: "お皿のふちを点線に合わせる",
    effect: "お皿のふちを「C」の形に切り取ると、奥行きと余白が生まれます。",
    subjects: "パスタ、カレー、スープ、サラダなど、丸い器の料理",
    steps: ["お皿のふちを点線に合わせる", "お皿は写真からはみ出してOK", "光は横から当てる"])
  public static let triangle = CompositionPreset(
    id: .triangle, name: "高さ・品数", technique: "三角構図", guide: .triangle, zoom: 1.5,
    hint: "いちばん高いものを三角のてっぺんに",
    effect: "三角の形に置くと、安定して見え、品数が多くてもまとまります。",
    subjects: "定食、何皿かを並べた食卓、バーガーのような高さのある料理",
    steps: ["いちばん高いものを奥に置く", "手前の2つの角に小皿や飲みものを置く", "少し斜め上から撮る"])
  public static let centered = CompositionPreset(
    id: .centered, name: "真上から", technique: "日の丸構図", guide: .centered, zoom: 1.5,
    hint: "真上から、お皿を点線の円に入れる",
    effect: "真ん中に置くと、何を撮ったかがひと目で伝わります。",
    subjects: "丼、ピザ、ラテアートなど、上の面を見せたいもの",
    steps: ["スマホを料理の真上で水平にする", "お皿を点線の円に入れる", "自分やスマホの影が落ちていないか見る"])
  public static let drink = CompositionPreset(
    id: .drink, name: "ドリンク", technique: "余白構図", guide: .drink, zoom: 2,
    hint: "グラスを点線に合わせて、上をあける",
    effect: "上に空きを作ると、グラスが引き立ち、お店の空気も写ります。",
    subjects: "コーヒー、ソーダ、パフェなど、縦に長いもの",
    steps: ["グラスを点線に合わせる", "横に近い角度で撮る", "窓の光がグラスの後ろや横から当たる向きにする"])
  public static let long = CompositionPreset(
    id: .long, name: "長いもの", technique: "対角線構図", guide: .diagonal, zoom: 1.5,
    hint: "長い料理を点線に沿って斜めに置く",
    effect: "斜めに置くと、動きが出て、長さも生きます。",
    subjects: "パウンドケーキ、エクレア、サンドイッチ、焼き魚など、細長いもの",
    steps: ["料理を点線に沿って斜めに置く", "お皿ごと回して向きを合わせる", "少し斜め上から撮る"])
  public static let closeup = CompositionPreset(
    id: .closeup, name: "アップ", technique: "クローズアップ", guide: .closeup, zoom: 2,
    hint: "点線からはみ出すまで近づく",
    effect: "大きく写すと、つやや質感が伝わります。",
    subjects: "ケーキの断面、とろけるチーズ、クリーム、焼き目",
    steps: ["見せたいところを決める", "点線からはみ出すまで近づく", "そこをタップしてピントを合わせる"])
  public static let thirds = CompositionPreset(
    id: .thirds, name: "テーブル全体", technique: "三分割構図", guide: .thirds, zoom: 1,
    hint: "主役の料理を点線の円に入れる",
    effect: "主役を端に寄せると、まわりの様子まで伝わる一枚になります。",
    subjects: "テーブルいっぱいの朝食、ケーキとコーヒー、旅先の食事",
    steps: ["主役の料理を点線の円に入れる", "残りの場所に飲みものや花を入れる", "関係ない物はよける"])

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
