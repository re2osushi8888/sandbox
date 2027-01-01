extension Article {
  static let landscape: [Article] = [
    Article(
      id: .horizonPosition, mode: .landscape, title: "地平線の位置",
      body: "地平線は、画面の真ん中を避けて、上か下に寄せます。\n空を見せたいなら下、手前を見せたいなら上です。",
      steps: [
        "空と手前のどちらを見せたいか決める", "地平線を点線に合わせる", "三分割の線と平行になっているか見る",
        "傾いたら、あとで写真アプリで直す",
      ],
      photo: .example(.horizon, index: 0), photoFocus: 0.6),
    Article(
      id: .nearObject, mode: .landscape, title: "手前に置くもの",
      body: "手前に花や石があると、奥行きが出ます。\n何もないと、平たく見えやすくなります。",
      steps: ["手前に置くものを探す", "近づいて、下の点線に入れる", "手前をタップしてピントを合わせる", "人を入れるなら、小さく端に置く"],
      photo: .example(.foreground, index: 0), photoFocus: 1),
    Article(
      id: .skyBrightness, mode: .landscape, title: "空の明るさ",
      body: "空が白く飛ぶときは、明るさを少し下げます。\n飛んでしまった空は、あとから直せません。",
      steps: ["空をタップする", "写真の上で指を少し下へ動かす", "暗すぎたら、少し戻す", "朝か夕方に撮る"],
      photo: .example(.horizon, index: 1), photoFocus: 0.7),
    Article(
      id: .straightBuilding, mode: .landscape, title: "建物をまっすぐ",
      body: "スマホを上に向けると、建物の縦の線が内側に倒れます。\n上に向けずに、後ろに下がって撮りましょう。",
      steps: [
        "スマホを地面に垂直に持つ", "建物から離れる", "屋根が入らなければ、さらに下がる", "余白を多めに撮り、写真アプリで切り抜く",
      ],
      photo: .example(.building, index: 0), photoFocus: 0.6),
    Article(
      id: .zoomChoice, mode: .landscape, title: "倍率の選び方",
      body: "迷ったら1で撮ります。\n0.5は広く写せる分、画面の端がゆがみます。",
      steps: [
        "狭い場所では、0.5のボタンを使う", "0.5のときは、人や建物を端に置かない", "遠くの一部を切り取るなら、5にする",
        "5のときは、ひじを体につける",
      ],
      photo: .example(.road, index: 0), photoFocus: 0.8),
    // 0.5（超広角）で撮るコツ。
    Article(
      id: .wideView, mode: .landscape, title: "0.5で広い景色を撮る",
      body: "0.5は、近くのものが大きく、遠くのものが小さく写ります。\n遠くの山だけを撮ると小さくなるので、手前から奥まで入れます。",
      steps: [
        "手前に岩や木が入る場所に立つ", "手前、真ん中、奥の3つが入るようにする", "四隅に指や余計なものがないか見る", "暗い場所では、0.5をやめて1で撮る",
      ],
      photo: .bundled("wide-lake"), presetID: .horizon, zoom: 0.5),
    Article(
      id: .wideGround, mode: .landscape, title: "0.5で地面の近くから撮る",
      body: "花や石にぐっと近づくと、手前が大きく写り、奥の景色まで広く入ります。\n立ったまま撮ると、手前が小さくなります。",
      steps: [
        "しゃがんで、花や石に手が届くまで近づく", "スマホを花と同じ高さまで下げる", "花や石を下の点線に入れる", "花や石をタップして、ピントを合わせる",
      ],
      photo: .bundled("wide-flowers"), photoFocus: 0.6, presetID: .foreground, zoom: 0.5),
    Article(
      id: .wideLookUp, mode: .landscape, title: "0.5で真上を見上げる",
      body: "木やビルの根元から見上げると、縦の線が空の一点に集まり、高さが強く出ます。\n線が倒れて写るのを、わざと使う撮り方です。",
      steps: [
        "幹や壁のすぐ近くに立つ", "0.5にして、スマホを真上に向ける", "線が集まる所を、画面の真ん中か角に置く", "空が白く飛んだら、明るさを少し下げる",
      ],
      photo: .bundled("wide-lookup")),
    Article(
      id: .widePuddle, mode: .landscape, title: "0.5で水たまりに映す",
      body: "レンズを水面すれすれに置くと、小さな水たまりでも湖のように写ります。\n雨上がりの、風がないときが向いています。",
      steps: [
        "木や建物が映る水たまりを探す", "スマホを上下逆さにして、レンズを水面に近づける", "水ぎわを真ん中の点線に合わせる",
        "逆さに保存されるので、写真アプリで回す",
      ],
      photo: .bundled("wide-puddle"), photoFocus: 0.55, presetID: .reflection, zoom: 0.5),
    Article(
      id: .wideFrame, mode: .landscape, title: "0.5で窓や門を額縁にする",
      body: "窓や門、トンネルの内側から撮ると、ふちが額縁になって景色に目が行きます。\n0.5なら、狭い場所でもふちまで入ります。",
      steps: ["窓や門から少し下がる", "0.5にして、ふちが途切れないように入れる", "外の景色をタップして、明るさを合わせる"],
      photo: .bundled("wide-window")),
  ]
}
