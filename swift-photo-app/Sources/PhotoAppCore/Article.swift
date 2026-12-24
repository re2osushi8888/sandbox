/// 撮り方のコツ（コラム）1本分。
public struct Article: Identifiable, Equatable, Sendable {
  public enum ID: String, CaseIterable, Sendable {
    case ramen, cCurve, triangle, windowLight, angles
  }

  public let id: ID
  /// 上部のバーに出す短い名前。
  public let label: String
  /// 一覧で折り返す位置に改行を入れた見出し。
  public let title: String
  public let topic: String
  public let body: String
  public let steps: [String]
  /// 「この構図で撮る」で選ばれる構図。
  public let presetID: CompositionPreset.ID

  public var headline: String { title.replacing("\n", with: "") }
}

extension Article {
  public static let featured = Article(
    id: .ramen, label: "ラーメンの撮り方", title: "湯気まで撮る、\nラーメンの一枚", topic: "光と角度",
    body: "湯気は、暗い背景の前で横や後ろから光が当たると浮かび上がります。\n運ばれてきたら、まず一枚。",
    steps: ["窓を奥か横にして座る", "暗い背景を選ぶ", "器のふちを「C」に沿わせる"],
    presetID: .cCurve)

  public static let list: [Article] = [
    Article(
      id: .cCurve, label: "C構図の解説", title: "C構図で、\n丸いお皿を生かす", topic: "構図",
      body: "お皿のふちを「C」の形に切り取ると、奥行きと余白が生まれます。\n点線に、お皿のふちを合わせてみましょう。",
      steps: ["2倍ズームで少し離れる", "お皿は少しはみ出してOK", "光は横から"],
      presetID: .cCurve),
    Article(
      id: .triangle, label: "三角構図の解説", title: "三角構図で\n品数を見せる", topic: "構図",
      body: "三角の角に料理を置くと、品数が多くてもまとまって見えます。\n高さのあるものは、いちばん奥の頂点に。",
      steps: ["背の高いものを奥に置く", "手前の2つの角に小皿を置く", "少し斜め上から撮る"],
      presetID: .triangle),
    Article(
      id: .windowLight, label: "光の選び方", title: "窓ぎわの光が\nいちばんおいしい", topic: "光",
      body: "やわらかい自然光は、料理のつやと立体感を引き出します。\n真上の照明だけの席より、窓ぎわの席へ。",
      steps: ["窓が横か斜め奥に来る席を選ぶ", "自分の影が落ちない向きに", "強い日差しはカーテン越しに"],
      presetID: .thirds),
    Article(
      id: .angles, label: "角度の選び方", title: "真上から撮る日、\n斜めから撮る日", topic: "角度",
      body: "丼やピザのように表面を見せたい料理は真上から。\nパフェやバーガーのように高さがある料理は斜めや横から。",
      steps: ["見せたい面を決める", "平たい料理は真上から", "高さのある料理は低めの角度から"],
      presetID: .centered),
  ]
}
