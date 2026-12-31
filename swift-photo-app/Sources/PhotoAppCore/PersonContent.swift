import CoreGraphics

/// 人物モードの説明と作例。
enum PersonContent {
  static let cafe = PresetContent(
    effect: "顔を上のほうに置くと、表情がまっすぐ伝わります。まわりは、お店の雰囲気として写ります。",
    subjects: "カフェのテーブルで向かい合って撮る、ドリンクを飲んでいるところ、窓ぎわで本を読んでいるところ",
    steps: ["顔を点線の円に入れる", "近づきすぎず、少し離れて撮る", "窓の光が顔の横から当たる席にする"],
    examples: [
      Example(
        id: "person-cafe-smile", caption: "顔を上のほうに置いて、ドリンクと席も一緒に",
        mark: .circle(center: CGPoint(x: 0.49, y: 0.47), radius: 0.1)),
      Example(
        id: "person-cafe-cup", caption: "カップで口が隠れても、目で表情は伝わる",
        mark: .circle(center: CGPoint(x: 0.47, y: 0.21), radius: 0.2)),
      Example(
        id: "person-cafe-window", caption: "窓の光を横から当てて、顔を真ん中の上に",
        mark: .circle(center: CGPoint(x: 0.5, y: 0.34), radius: 0.12)),
    ])

  static let fullBody = PresetContent(
    effect: "頭から足先まで入れると、服や歩いている様子、まわりの景色まで残ります。",
    subjects: "旅先の街歩き、横断歩道や路地、お店や門の前に立っているところ",
    steps: ["頭から足先まで点線に入れる", "スマホを腰の高さで構えて、足先を下の端の近くに置く", "電柱や線が頭にかからない位置に立ってもらう"],
    examples: [
      Example(
        id: "person-fullbody-crossing", caption: "足先を下の端の近くに入れて、道の広がりも写す",
        mark: .box(
          center: CGPoint(x: 0.52, y: 0.545), size: CGSize(width: 0.39, height: 1.13), degrees: 0)),
      Example(
        id: "person-fullbody-rain", caption: "歩いている途中を、頭から足先まで入れる",
        mark: .box(
          center: CGPoint(x: 0.45, y: 0.575), size: CGSize(width: 0.31, height: 0.97), degrees: 0)),
      Example(
        id: "person-fullbody-gate", caption: "門のそばに立ってもらい、足元まで入れる",
        mark: .box(
          center: CGPoint(x: 0.525, y: 0.565), size: CGSize(width: 0.28, height: 1.05), degrees: 0)),
    ])

  static let withView = PresetContent(
    effect: "人を右に寄せると、残りに景色が広がって、どこで撮ったかが伝わります。",
    subjects: "湖や海、展望台、古い街並みなど、旅先の景色の前",
    steps: ["人を右の点線に入れる", "人は小さめでいいので、景色を広く残す", "水平線や地面が傾いていないか、グリッドで見る"],
    examples: [
      Example(
        id: "person-withview-arch", caption: "人を右に置いて、遺跡の窓から景色を見せる",
        mark: .box(
          center: CGPoint(x: 0.74, y: 0.7), size: CGSize(width: 0.24, height: 0.5), degrees: 0)),
      Example(
        id: "person-withview-rock", caption: "人は小さくていい。海と空を広く残す",
        mark: .box(
          center: CGPoint(x: 0.74, y: 0.47), size: CGSize(width: 0.17, height: 0.29), degrees: 0)),
      Example(
        id: "person-withview-lake", caption: "湖を背にして座ってもらい、水面を後ろに広げる",
        mark: .box(
          center: CGPoint(x: 0.48, y: 0.63), size: CGSize(width: 0.52, height: 0.67), degrees: 0)),
    ])

  static let faceCloseup = PresetContent(
    effect: "顔が大きく写ると、表情や目の光まで伝わります。",
    subjects: "笑った顔、ふとした表情、窓ぎわのやわらかい光の中",
    steps: ["顔を点線の円に合わせる", "近づくとゆがむので、少し離れてズームで寄る", "窓のやわらかい光を横から当てる"],
    examples: [
      Example(
        id: "person-facecloseup-laugh", caption: "笑った顔を、画面いっぱいに入れる",
        mark: .circle(center: CGPoint(x: 0.54, y: 0.4), radius: 0.33)),
      Example(
        id: "person-facecloseup-curls", caption: "まっすぐこちらを見る顔は、真ん中より少し上に",
        mark: .circle(center: CGPoint(x: 0.58, y: 0.35), radius: 0.27)),
      Example(
        id: "person-facecloseup-hair", caption: "目が画面の真ん中より上に来る高さで撮る",
        mark: .circle(center: CGPoint(x: 0.59, y: 0.41), radius: 0.22)),
    ])

  static let profile = PresetContent(
    effect: "見ている先をあけると、視線の先まで想像できる、静かな一枚になります。",
    subjects: "窓の外を見ているところ、海や景色を眺めているところ、ふと上を向いたとき",
    steps: ["横顔を左の点線に入れる", "見ている先の右側を広くあける", "近づくとゆがむので、少し離れてズームで寄る"],
    examples: [
      Example(
        id: "person-profile-up", caption: "上を向く先に、白い余白をたっぷり残す",
        mark: .circle(center: CGPoint(x: 0.57, y: 0.34), radius: 0.13)),
      Example(
        id: "person-profile-smile", caption: "海のほうを見ているなら、その先をあける",
        mark: .circle(center: CGPoint(x: 0.36, y: 0.45), radius: 0.3)),
      Example(
        id: "person-profile-pier", caption: "遠くを見る横顔は、見ている先を広く残す",
        mark: .circle(center: CGPoint(x: 0.33, y: 0.46), radius: 0.2)),
    ])

  static let selfie = PresetContent(
    effect: "顔を上のほうの真ん中に置くと、表情が伝わり、後ろの景色も残ります。",
    subjects: "ひとりの旅先、カフェでのひととき、髪型や服を見せたいとき",
    steps: ["腕をのばして、顔を点線の円に入れる", "目の高さか、少し上に構える", "画面ではなく、上のレンズを見る", "窓や空の明るいほうを向く"],
    examples: [
      // 1枚目は一覧の小さな写真にも使うので、顔が真ん中にあるものにする。
      Example(
        id: "person-facecloseup-hair", caption: "少し上から撮ると、目が大きく見える",
        mark: .circle(center: CGPoint(x: 0.59, y: 0.41), radius: 0.22)),
      Example(
        id: "person-selfie-smile", caption: "レンズを見て笑うと、目が合う写真になる",
        mark: .circle(center: CGPoint(x: 0.6, y: 0.25), radius: 0.22)),
      Example(
        id: "person-selfie-scarf", caption: "顔を上のほうに置くと、服と後ろの景色も入る",
        mark: .circle(center: CGPoint(x: 0.5, y: 0.28), radius: 0.18)),
    ])

  static let groupSelfie = PresetContent(
    effect: "顔を点線の中に集めると、端の人が切れず、全員の表情が伝わります。",
    subjects: "友だちや家族との旅先、カフェでの集まり、記念の写真",
    steps: [
      "全員の顔を点線の中に集めて、大きさをそろえる", "背の高い人は後ろ、低い人は前に並ぶ", "スマホを立てて置き、タイマーで少し下がる",
      "全員でレンズを見る",
    ],
    examples: [])

  static let viewSelfie = PresetContent(
    effect: "顔を左に寄せると、反対側に景色が広がって、どこで撮ったかが伝わります。",
    subjects: "海や展望台、古い街並みなど、旅先の景色の前でのひとり",
    steps: [
      "顔を左の点線の円に入れる", "右側に景色を入れる", "スマホを立てて置き、タイマーで少し下がると景色が広く入る",
      "空が真っ白なら、写真の上で指を少し下へ動かす",
    ],
    examples: [
      Example(
        id: "person-withview-rock", caption: "人は小さくていい。海と空を広く残す",
        mark: .box(
          center: CGPoint(x: 0.74, y: 0.47), size: CGSize(width: 0.17, height: 0.29), degrees: 0)),
      Example(
        id: "person-withview-arch", caption: "人を片側に置いて、遺跡の窓から景色を見せる",
        mark: .box(
          center: CGPoint(x: 0.74, y: 0.7), size: CGSize(width: 0.24, height: 0.5), degrees: 0)),
    ])
}
