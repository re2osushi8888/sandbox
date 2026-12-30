import CoreGraphics

/// 風景モードの説明と作例。
enum LandscapeContent {
  static let horizon = PresetContent(
    effect: "地平線をまっすぐ置くと、落ち着いた一枚になります。朝や夕方の、光がやわらかい時間に撮ると、空と水面の色が出やすくなります。",
    subjects: "海辺の夕焼け、湖、草原、海に続く桟橋など、遠くまで見渡せる景色",
    steps: [
      "地平線や海の線を点線に合わせる",
      "スマホを水平にして、線が傾いていないか見る",
      "空を広く見せるなら線を下に、海や地面を見せるなら線を上に置く",
    ],
    examples: [
      Example(
        id: "landscape-horizon-sunset", caption: "水平線を下寄りに置くと、夕焼けの空を広く残せる",
        mark: .line([CGPoint(x: 0, y: 0.68), CGPoint(x: 1, y: 0.68)])),
      Example(
        id: "landscape-horizon-pier", caption: "海と空の境目をまっすぐ置くと、桟橋が遠くまで続く感じが出る",
        mark: .line([CGPoint(x: 0, y: 0.68), CGPoint(x: 1, y: 0.68)])),
      Example(
        id: "landscape-horizon-lake", caption: "岸の線を点線に合わせると、空と水面の広さが伝わる",
        mark: .line([CGPoint(x: 0, y: 0.62), CGPoint(x: 1, y: 0.62)])),
    ])

  static let road = PresetContent(
    effect: "道が奥へ向かう線にすると、目が道の先へ流れて、奥行きと広がりが出ます。",
    subjects: "まっすぐ続く田舎道、並木道、山へ続くカーブ、海沿いの道",
    steps: [
      "道の先を点線のてっぺんに合わせる",
      "道の両側を点線の斜めの線に沿わせる",
      "道の真ん中に立ち、スマホを水平にして撮る",
    ],
    examples: [
      Example(
        id: "landscape-road-curve", caption: "カーブの先を点線のてっぺんに置くと、道の続きが見える",
        mark: .line([
          CGPoint(x: 0.02, y: 0.98), CGPoint(x: 0.2, y: 0.76), CGPoint(x: 0.38, y: 0.6),
          CGPoint(x: 0.48, y: 0.55),
        ])),
      Example(
        id: "landscape-road-trees", caption: "並木の中央に道を通すと、奥まで目が引き込まれる",
        mark: .line([CGPoint(x: 0.03, y: 1), CGPoint(x: 0.49, y: 0.45), CGPoint(x: 0.97, y: 1)])),
      Example(
        id: "landscape-road-straight", caption: "白線を点線に沿わせると、道が遠くまで続く感じになる",
        mark: .line([CGPoint(x: 0, y: 0.87), CGPoint(x: 0.5, y: 0.56), CGPoint(x: 1, y: 0.82)])),
    ])

  static let reflection = PresetContent(
    effect: "水に映った景色が上と下で対になり、静かで落ち着いた一枚になります。",
    subjects: "湖、池、川、海辺の夕方の水面、建物が映る川沿い",
    steps: [
      "水ぎわの線を点線に合わせる",
      "風が弱く、水面が鏡のように静かな朝や夕方に撮る",
      "スマホを水平にして、線が傾いていないか見る",
    ],
    examples: [
      Example(
        id: "landscape-reflection-lake", caption: "水ぎわを真ん中に置くと、空と山が上下対称に映る",
        mark: .line([CGPoint(x: 0, y: 0.5), CGPoint(x: 1, y: 0.5)])),
      Example(
        id: "landscape-reflection-mountain", caption: "水ぎわの線を真ん中に置くと、山が水に映って見える",
        mark: .line([CGPoint(x: 0, y: 0.51), CGPoint(x: 1, y: 0.51)])),
      Example(
        id: "landscape-reflection-town", caption: "建物の足元を線に合わせると、街が水に映る",
        mark: .line([CGPoint(x: 0, y: 0.53), CGPoint(x: 1, y: 0.53)])),
    ])

  static let building = PresetContent(
    effect: "建物を真ん中に置いて正面から撮ると、左右が同じ形になり、まっすぐで落ち着いた印象になります。",
    subjects: "寺、教会、美術館、橋の先の城、アーケードの通りなど、左右が同じ形の建物",
    steps: [
      "建物を点線の真ん中にまっすぐ入れる",
      "建物の正面に立ち、左右の真ん中に建物がくるように動く",
      "建物の縦の線が傾いていないか見る",
    ],
    examples: [
      Example(
        id: "landscape-building-arcade", caption: "通路の真ん中に立つと、アーチが左右対称に並ぶ",
        mark: .box(
          center: CGPoint(x: 0.5, y: 0.52), size: CGSize(width: 0.86, height: 1.2), degrees: 0)),
      Example(
        id: "landscape-building-round", caption: "建物の真ん中に点線を合わせると、丸い屋根まで収まる",
        mark: .box(
          center: CGPoint(x: 0.5, y: 0.555), size: CGSize(width: 0.92, height: 1.15), degrees: 0)),
      Example(
        id: "landscape-building-castle", caption: "橋の真ん中に立つと、城へまっすぐ続く道が見える",
        mark: .box(
          center: CGPoint(x: 0.5, y: 0.5), size: CGSize(width: 0.8, height: 1.0), degrees: 0)),
    ])

  static let foreground = PresetContent(
    effect: "手前に花を大きく入れると、奥の景色との距離が生まれ、写真に奥行きが出ます。",
    subjects: "道端や庭の花、草むら、畑の花、窓辺の植物",
    steps: [
      "花や草を下の点線に入れる",
      "しゃがんで、花を手前に大きく写す",
      "朝や夕方の、光がやわらかい時間に撮る",
    ],
    examples: [
      Example(
        id: "landscape-foreground-wildflowers", caption: "手前の野の花を下に入れると、奥の森まで広がりが出る",
        mark: .box(
          center: CGPoint(x: 0.5, y: 0.85), size: CGSize(width: 0.9, height: 0.4), degrees: 0)),
      Example(
        id: "landscape-foreground-lupine", caption: "手前のルピナスを下に入れると、奥の草原まで写る",
        mark: .box(
          center: CGPoint(x: 0.5, y: 0.8), size: CGSize(width: 0.9, height: 0.5), degrees: 0)),
      Example(
        id: "landscape-foreground-coast", caption: "手前の草を下の点線に入れると、奥の海と丘が広く見える",
        mark: .box(
          center: CGPoint(x: 0.5, y: 0.8), size: CGSize(width: 0.9, height: 0.45), degrees: 0)),
    ])
}
