extension Article {
  static let person: [Article] = [
    Article(
      id: .faceLight, mode: .person, title: "顔に当たる光",
      body: "窓の光が顔に斜めから当たると、やわらかく写ります。\n窓を背にすると顔が暗くなるので、席を変えるか、明るさを上げましょう。",
      steps: [
        "窓が横か斜め前に来る席にする", "顔を窓のほうへ少し向けてもらう", "顔をタップしてピントを合わせる",
        "暗いときは、写真の上で指を上へ動かす",
      ],
      photo: .example(.cafe, index: 0), photoFocus: 0.6,
      lights: LightExample.person),
    Article(
      id: .faceDistance, mode: .person, title: "顔までの距離",
      body: "顔に近づきすぎると、鼻が大きく写って、印象が変わりやすくなります。\n少し離れて、倍率を上げて撮りましょう。",
      steps: ["2のボタンで倍率を上げる", "相手から少し離れて構える", "顔は画面の端でなく、中央に置く", "倍率が高いときは、ひじを体につける"],
      photo: .example(.faceCloseup, index: 0), photoFocus: 0.25),
    Article(
      id: .cameraHeight, mode: .person, title: "カメラの高さ",
      body: "顔は目の高さ、全身はおなかから腰の高さで撮ると、見たままのバランスで写ります。\n上から見下ろすと、頭が大きく写ります。",
      steps: ["顔は、目と同じ高さか少し上から", "全身は、ひざを曲げておなかの高さに", "体を切るなら、ももの途中かひざ下で", "ひざや足首、手首では切らない"],
      photo: .example(.fullBody, index: 0), photoFocus: 0.15),
    Article(
      id: .behindHead, mode: .person, title: "頭の後ろ",
      body: "頭の後ろに電柱や枝があると、頭から生えたように見えます。\n撮る前に、相手の頭の後ろを見ましょう。",
      steps: ["頭の後ろの縦の線を探す", "自分が左右に1歩動いて、線を外す", "相手が向く先は、あけておく"],
      photo: .example(.profile, index: 0), photoFocus: 0.35),
    Article(
      id: .calling, mode: .person, title: "声のかけ方",
      body: "「笑って」と言うより、話しかけるほうが、自然な顔になりやすくなります。\n手は、カップなどを持ってもらうと自然です。",
      steps: ["撮る前に「撮るよ」と声をかける", "好きな話をして、笑ったときに撮る", "カップを持ってもらう", "何枚か続けて撮り、あとで選ぶ"],
      photo: .example(.withView, index: 0), photoFocus: 0.8),
    Article(
      id: .selfie, mode: .person, title: "自撮りの撮り方",
      body: "画面の自分を見ていると、写真では目線が少し下にずれます。\n撮るときだけ、画面の上にあるレンズを見ましょう。",
      steps: ["窓のほうを向いて、顔を明るくする", "腕をのばして、顔から離す", "目の高さか、少し上に構える", "レンズを見て撮る"],
      photo: .example(.selfie, index: 0), photoFocus: 0.1, presetID: .selfie),
    Article(
      id: .groupSelfie, mode: .person, title: "みんなで自撮り",
      body: "横一列に並ぶと、端の人が切れたり、横に広がって写ったりします。\n前後に重なって、顔を真ん中に集めましょう。",
      steps: [
        "腕が長い人が、少し高い位置から撮る", "背の高い人は後ろ、低い人は前で、点線の中に集まる",
        "人数が多いときは、スマホを立てて置き、タイマーを使う",
        "全員でレンズを見て、何枚か続けて撮る",
      ],
      photo: .symbol("person.3.fill"), presetID: .groupSelfie),
    Article(
      id: .viewSelfie, mode: .person, title: "自分と景色を一緒に撮る",
      body: "顔を真ん中に置くと、景色が隠れてしまいます。\n顔を点線の円に入れて、反対側に景色を入れましょう。",
      steps: [
        "見せたい景色を背にして立つ", "腕をのばし、顔を点線の円に入れる", "景色を広く入れたいときは、スマホを立てて置き、タイマーで下がる",
        "空が真っ白なら、写真の上で指を少し下へ動かす",
      ],
      photo: .example(.viewSelfie, index: 0), presetID: .viewSelfie),
  ]
}
