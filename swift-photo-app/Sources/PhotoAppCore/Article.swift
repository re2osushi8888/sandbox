/// 撮り方のコツ1本分。
public struct Article: Identifiable, Equatable, Sendable {
  public enum ID: String, CaseIterable, Sendable {
    case subject, cleanup, windowLight, angles, hands, ramen
  }

  public let id: ID
  /// 何の話かがそのまま分かる見出し。飾った言い回しにしない。
  public let title: String
  public let body: String
  public let steps: [String]
  /// 撮り方がひとつに決まる料理のコツだけが持つ。ボタンを押すと、この撮り方に切り替わる。
  public var presetID: CompositionPreset.ID? = nil
}

extension Article {
  public static let list: [Article] = [
    Article(
      id: .subject, title: "主役を決める",
      body: "全部を見せようとすると、何の写真か伝わりにくくなります。\n「いちばんおいしそうなのはどこ？」を、ひとつだけ決めましょう。",
      steps: ["湯気、とろみ、断面、高さから選ぶ", "主役が手前に来るようにお皿を回す", "主役をタップしてピントを合わせる"]),
    Article(
      id: .cleanup, title: "テーブルを片づける",
      body: "料理のまわりに物が少ないほど、料理が目立ちます。\n空いた場所は、埋めなくて大丈夫です。",
      steps: ["おしぼり、レシート、スマホをよける", "使わないカトラリーは外に出す", "写真の端まで見てから撮る"]),
    Article(
      id: .windowLight, title: "光の向き",
      body: "横や斜め後ろから光が当たると、つやと立体感が出ます。\n真上の照明だけの席より、窓ぎわの席が向いています。",
      steps: [
        "窓が横か斜め奥に来る席を選ぶ", "席を選べないときは、お皿を回して試す", "自分の影が料理に落ちない向きにする",
        "強い日差しはカーテン越しにする",
      ]),
    Article(
      id: .angles, title: "撮る角度",
      body: "丼やピザのように表面を見せたい料理は真上から撮ります。\nパフェやバーガーのように高さがある料理は、横に近い角度から撮ります。",
      steps: ["見せたい面を決める", "平たい料理は真上から", "高さのある料理は低い位置から", "迷ったら、座ったまま斜め上から"]),
    Article(
      id: .hands, title: "手を入れる",
      body: "手が写ると、一緒に食事をしている感じが出ます。\n一緒にいる人に、ひと声かけてから撮りましょう。",
      steps: ["カップやフォークを持ってもらう", "顔は入れず、手元だけを写す", "何枚か続けて撮る"]),
    Article(
      id: .ramen, title: "ラーメンの撮り方",
      body: "湯気は、暗い背景の前で、横や後ろから光が当たると写ります。\n冷める前に撮りましょう。",
      steps: ["窓が横か奥に来る席に座る", "器の奥が暗くなる向きにする", "麺や具の、食べたいところをタップする"],
      presetID: .cCurve),
  ]
}
