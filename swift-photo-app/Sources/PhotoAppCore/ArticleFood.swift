extension Article {
  static let food: [Article] = [
    Article(
      id: .subject, mode: .food, title: "主役を決める",
      body: "全部を見せようとすると、何の写真か伝わりにくくなります。\n「いちばんおいしそうなのはどこ？」を、ひとつだけ決めましょう。",
      steps: ["湯気、とろみ、断面、高さから選ぶ", "主役が手前に来るようにお皿を回す", "主役をタップしてピントを合わせる"],
      photo: .bundled("triangle-burger"), photoFocus: 0.35),
    Article(
      id: .cleanup, mode: .food, title: "テーブルを片づける",
      body: "料理のまわりに物が少ないほど、料理が目立ちます。\n空いた場所は、埋めなくて大丈夫です。",
      steps: ["おしぼり、レシート、スマホをよける", "使わないカトラリーは外に出す", "写真の端まで見てから撮る"],
      photo: .bundled("center-coffee"), photoFocus: 0.35),
    Article(
      id: .windowLight, mode: .food, title: "光の向き",
      body: "横や斜め後ろから光が当たると、つやと立体感が出ます。\n真上の照明だけの席より、窓ぎわの席が向いています。",
      steps: [
        "窓が横か斜め奥に来る席を選ぶ", "席を選べないときは、お皿を回して試す", "自分の影が料理に落ちない向きにする",
        "強い日差しはカーテン越しにする",
      ],
      photo: .bundled("light-latte"),
      lights: LightExample.food),
    Article(
      id: .angles, mode: .food, title: "撮る角度",
      body: "丼やピザのように表面を見せたい料理は真上から撮ります。\nパフェやバーガーのように高さがある料理は、横に近い角度から撮ります。",
      steps: ["見せたい面を決める", "平たい料理は真上から", "高さのある料理は低い位置から", "迷ったら、座ったまま斜め上から"],
      photo: .bundled("center-pasta"), photoFocus: 0.55),
    Article(
      id: .hands, mode: .food, title: "手を入れる",
      body: "手が写ると、一緒に食事をしている感じが出ます。\n一緒にいる人に、ひと声かけてから撮りましょう。",
      steps: ["カップやフォークを持ってもらう", "顔は入れず、手元だけを写す", "何枚か続けて撮る"],
      photo: .bundled("long-loaf"), photoFocus: 0),
    Article(
      id: .ramen, mode: .food, title: "ラーメンの撮り方",
      body: "湯気は、暗い背景の前で、横や後ろから光が当たると写ります。\n冷める前に撮りましょう。",
      steps: ["窓が横か奥に来る席に座る", "器の奥が暗くなる向きにする", "麺や具の、食べたいところをタップする"],
      photo: .bundled("closeup-ramen"), photoFocus: 0.1, presetID: .cCurve),
    Article(
      id: .yellowLight, mode: .food, title: "黄色い照明の色",
      body: "店内の電球と窓の光が混ざると、料理の色が不自然になることがあります。\n撮ったあとに「整える」を押すと、黄色っぽさを減らせます。",
      steps: ["窓の光が当たる位置にお皿を動かす", "白いお皿が白く写るか画面で見る", "黄色すぎたら、撮った写真を開いて「整える」を押す"],
      photo: .bundled("thirds-cake"), photoFocus: 0.7),
    Article(
      id: .glossAndCut, mode: .food, title: "つやと断面",
      body: "つやは、奥や横から光が当たると強まります。\n断面や中身を見せると、食べたいところが伝わります。",
      steps: ["光が奥か横から来る向きにお皿を回す", "断面やとろみのある面を手前に向ける", "その部分をタップしてピントを合わせる"],
      photo: .bundled("long-brownie"), photoFocus: 0.3),
    Article(
      id: .distance, mode: .food, title: "近づく距離",
      body: "広角で近づくと、手前の料理が大きくゆがんで見えやすくなります。\n少し離れて倍率を上げると、自然に写りやすくなります。",
      steps: ["1で撮れる距離から、半歩下がる", "2のボタンで倍率を上げる", "何の料理か分かる距離で止める"],
      photo: .bundled("closeup-cupcake"), photoFocus: 0.1),
    Article(
      id: .zoomQuality, mode: .food, title: "倍率と画質",
      body: "ボタンの0.5・1・2・5は、画質が落ちにくい倍率です。\nその間の倍率は、写真の一部を引きのばすので、少し粗くなります。",
      steps: ["まず1か2のボタンで撮る", "料理から20cm以上離す", "5は、1.5mより遠いものに使う", "暗い店では、5を使わず2で撮る"],
      photo: .bundled("curve-tagliatelle")),
    Article(
      id: .brightness, mode: .food, title: "明るさ",
      body: "写真をタップしてピントを合わせ、写真の上で指を上下に動かすと、明るさを変えられます。\n主役がおいしそうに見える明るさで止めましょう。",
      steps: ["主役をタップする", "写真の上で指を上下に動かす", "白い部分が真っ白に飛んでいないか見る"],
      photo: .bundled("thirds-window"), photoFocus: 0.7),
  ]
}
