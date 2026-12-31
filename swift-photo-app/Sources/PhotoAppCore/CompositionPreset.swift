/// 料理のタイプごとの「良い設定」とアシスト線のセット。増やすときはデータを足すだけでよい。
public struct CompositionPreset: Identifiable, Equatable, Sendable {
  public enum ID: String, CaseIterable, Sendable {
    case cCurve, triangle, centered, drink, long, closeup, thirds
    case cafe, fullBody, withView, faceCloseup, profile, selfie, groupSelfie, viewSelfie
    case horizon, road, reflection, building, foreground
  }

  public let id: ID
  public let mode: ShootingMode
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
  /// 使うカメラ。この撮り方を選ぶと、自動で切り替わる。
  public var side = CameraSide.back
}

extension CompositionPreset {
  /// 料理モードの選択肢。並び順がそのまま画面の並びと横スライドの順番になる。
  public static let food: [CompositionPreset] = [
    cCurve, triangle, centered, drink, long, closeup, thirds,
  ]

  public static let cCurve = CompositionPreset(
    id: .cCurve, mode: .food, name: "丸いお皿", technique: "C構図", guide: .cCurve, zoom: 2,
    hint: "お皿のふちを点線に合わせる",
    effect: "お皿のふちを「C」の形に切り取ると、奥行きと余白が生まれます。",
    subjects: "パスタ、カレー、スープ、サラダなど、丸い器の料理",
    steps: ["お皿のふちを点線に合わせる", "お皿は写真からはみ出してOK", "光は横から当てる"])
  public static let triangle = CompositionPreset(
    id: .triangle, mode: .food, name: "高さ・品数", technique: "三角構図", guide: .triangle, zoom: 2,
    hint: "いちばん高いものを三角のてっぺんに",
    effect: "三角の形に置くと、安定して見え、品数が多くてもまとまります。",
    subjects: "定食、何皿かを並べた食卓、バーガーのような高さのある料理",
    steps: [
      "いちばん高いものを奥に置く", "手前の2つの角に小皿や飲みものを置く", "バーガーなど高い料理は、低い位置から撮る",
      "何皿も並べたときは、少し斜め上から撮る",
    ])
  public static let centered = CompositionPreset(
    id: .centered, mode: .food, name: "真上から", technique: "日の丸構図", guide: .centered, zoom: 2,
    hint: "真上から、お皿を点線の円に入れる",
    effect: "真ん中に置くと、何を撮ったかがひと目で伝わります。",
    subjects: "丼、ピザ、ラテアートなど、上の面を見せたいもの",
    steps: [
      "スマホを料理の真上で水平にする", "お皿を点線の円に入れる", "自分やスマホの影が落ちていないか見る",
      "端に薬味など小さな物を足してもよい",
    ])
  public static let drink = CompositionPreset(
    id: .drink, mode: .food, name: "ドリンク", technique: "余白構図", guide: .drink, zoom: 2,
    hint: "グラスを点線に合わせて、上をあける",
    effect: "上に空きを作ると、グラスが引き立ち、お店の空気も写ります。",
    subjects: "コーヒー、ソーダ、パフェなど、縦に長いもの",
    steps: ["グラスを点線に合わせる", "横に近い角度で撮る", "窓の光がグラスの後ろや横から当たる向きにする"])
  public static let long = CompositionPreset(
    id: .long, mode: .food, name: "長いもの", technique: "対角線構図", guide: .diagonal, zoom: 2,
    hint: "長い料理を点線に沿って斜めに置く",
    effect: "斜めに置くと、動きが出て、長さも生きます。",
    subjects: "パウンドケーキ、エクレア、サンドイッチ、焼き魚など、細長いもの",
    steps: ["料理を点線に沿って斜めに置く", "お皿ごと回して向きを合わせる", "少し斜め上から撮る"])
  public static let closeup = CompositionPreset(
    id: .closeup, mode: .food, name: "アップ", technique: "クローズアップ", guide: .closeup, zoom: 2,
    hint: "点線からはみ出すまで近づく",
    effect: "大きく写すと、つやや質感が伝わります。",
    subjects: "ケーキの断面、とろけるチーズ、クリーム、焼き目",
    steps: ["見せたいところを決める", "点線からはみ出すまで近づく", "そこをタップしてピントを合わせる"])
  public static let thirds = CompositionPreset(
    id: .thirds, mode: .food, name: "テーブル全体", technique: "三分割構図", guide: .thirds, zoom: 1,
    hint: "主役の料理を点線の円に入れる",
    effect: "主役を端に寄せると、まわりの様子まで伝わる一枚になります。",
    subjects: "テーブルいっぱいの朝食、ケーキとコーヒー、旅先の食事",
    steps: ["主役の料理を点線の円に入れる", "残りの場所に飲みものや花を入れる", "関係ない物はよける"])

  /// 人物モードの選択肢。
  public static let person: [CompositionPreset] = [
    cafe, fullBody, withView, faceCloseup, profile, selfie,
    groupSelfie, viewSelfie,
  ]

  public static let cafe = CompositionPreset(
    id: .cafe, mode: .person, name: "カフェで", technique: "日の丸構図", guide: .cafe, zoom: 2,
    hint: "顔を点線の円に入れる", content: PersonContent.cafe)
  public static let fullBody = CompositionPreset(
    id: .fullBody, mode: .person, name: "全身", technique: "全身構図", guide: .fullBody, zoom: 1,
    hint: "頭から足先まで点線に入れる", content: PersonContent.fullBody)
  public static let withView = CompositionPreset(
    id: .withView, mode: .person, name: "景色と一緒に", technique: "三分割構図",
    guide: .withView, zoom: 1,
    hint: "人を点線に入れて、景色を広く残す", content: PersonContent.withView)
  public static let faceCloseup = CompositionPreset(
    id: .faceCloseup, mode: .person, name: "顔アップ", technique: "クローズアップ",
    guide: .faceCloseup, zoom: 2,
    hint: "顔を点線の円に合わせる", content: PersonContent.faceCloseup)
  public static let profile = CompositionPreset(
    id: .profile, mode: .person, name: "横顔", technique: "余白構図", guide: .profile, zoom: 2,
    hint: "横顔を点線に入れて、見ている先をあける", content: PersonContent.profile)
  public static let selfie = CompositionPreset(
    id: .selfie, mode: .person, name: "自撮り", technique: "日の丸構図", guide: .selfie, zoom: 1,
    hint: "顔を点線の円に入れて、上のレンズを見る", content: PersonContent.selfie, side: .front)
  public static let groupSelfie = CompositionPreset(
    id: .groupSelfie, mode: .person, name: "みんなで自撮り", technique: "集合構図",
    guide: .groupSelfie, zoom: 1,
    hint: "みんなの顔を点線の中に集める", content: PersonContent.groupSelfie, side: .front)
  public static let viewSelfie = CompositionPreset(
    id: .viewSelfie, mode: .person, name: "景色と自撮り", technique: "三分割構図",
    guide: .viewSelfie, zoom: 1,
    hint: "顔を点線に入れて、反対側に景色を入れる", content: PersonContent.viewSelfie, side: .front)

  /// 風景モードの選択肢。
  public static let landscape: [CompositionPreset] = [
    horizon, road, reflection, building, foreground,
  ]

  public static let horizon = CompositionPreset(
    id: .horizon, mode: .landscape, name: "広い景色", technique: "三分割構図",
    guide: .horizon, zoom: 1,
    hint: "地平線や海の線を点線に合わせる", content: LandscapeContent.horizon)
  public static let road = CompositionPreset(
    id: .road, mode: .landscape, name: "道・並木", technique: "放射線構図", guide: .road, zoom: 1,
    hint: "道の先を点線のてっぺんに合わせる", content: LandscapeContent.road)
  public static let reflection = CompositionPreset(
    id: .reflection, mode: .landscape, name: "水面", technique: "上下対称の構図",
    guide: .reflection, zoom: 1,
    hint: "水ぎわの線を点線に合わせる", content: LandscapeContent.reflection)
  public static let building = CompositionPreset(
    id: .building, mode: .landscape, name: "建物", technique: "左右対称の構図",
    guide: .building, zoom: 1,
    hint: "建物を点線の真ん中にまっすぐ入れる", content: LandscapeContent.building)
  public static let foreground = CompositionPreset(
    id: .foreground, mode: .landscape, name: "手前に花", technique: "前景構図",
    guide: .foreground, zoom: 1,
    hint: "花や葉を下の点線に入れて、手前に写す", content: LandscapeContent.foreground)

  /// すべてのモードの選択肢。
  public static let all: [CompositionPreset] = food + person + landscape

  /// どのモードの構図でも、id から探す。
  public static func preset(_ id: ID) -> CompositionPreset {
    all.first { $0.id == id } ?? cCurve
  }

  /// 横スライドで移動する先。同じモードの中だけを動き、端ではそれ以上動かない。
  public func neighbor(_ direction: SlideDirection) -> CompositionPreset {
    let presets = mode.presets
    guard let index = presets.firstIndex(of: self) else { return self }
    let target = index + (direction == .next ? 1 : -1)
    return presets.indices.contains(target) ? presets[target] : self
  }

  fileprivate init(
    id: ID, mode: ShootingMode, name: String, technique: String, guide: Guide, zoom: Double,
    hint: String, content: PresetContent, side: CameraSide = .back
  ) {
    self.init(
      id: id, mode: mode, name: name, technique: technique, guide: guide, zoom: zoom, hint: hint,
      effect: content.effect, subjects: content.subjects, steps: content.steps, side: side)
  }
}

/// 撮るものの種類。モードを切り替えると、構図の選択肢が入れ替わる。
public enum ShootingMode: CaseIterable, Sendable {
  case food, person, landscape

  public var name: String {
    switch self {
    case .food: "料理"
    case .person: "人物"
    case .landscape: "風景"
    }
  }

  /// このモードの選択肢。並び順がそのまま画面の並びと横スライドの順番になる。
  public var presets: [CompositionPreset] {
    switch self {
    case .food: CompositionPreset.food
    case .person: CompositionPreset.person
    case .landscape: CompositionPreset.landscape
    }
  }
}

/// 画面の裏と表、どちらのカメラで撮るか。
public enum CameraSide: Sendable {
  case back, front
}

public enum SlideDirection: Sendable {
  case previous, next
}
