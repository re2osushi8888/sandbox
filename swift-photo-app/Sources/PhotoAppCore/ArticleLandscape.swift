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
  ]
}
