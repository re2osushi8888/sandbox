# 料理カメラ（PhotoApp）

構図のアシスト線に合わせて撮るだけで、料理がおいしそうに写る iPhone アプリ。
構図を選ぶと、アシスト線・ズーム・ヒントがまとめて切り替わる。

- 対象: iOS 18 以降。今は個人用で、iPhone 16 Pro だけで動かす前提
- 開発に必要なもの: Xcode、[mise](https://mise.jdx.dev/)
  （2026年12月時点の App Store 版 Xcode 27.3 には macOS 26.6 以降が必要）

誰のためのアプリかは [docs/persona.md](docs/persona.md) を参照。

## iPhone で動かす

1. Xcode を起動し、Settings > Accounts で Apple ID を追加する（無料のもので可）
2. iPhone の「設定 > プライバシーとセキュリティ > デベロッパモード」をオンにする
   （項目がなければ、iPhone を Mac につないで Xcode を開くと現れる）
3. `mise install && mise run open`
4. Xcode の Signing & Capabilities で Team を選び、接続した iPhone を選んで実行（⌘R）
5. 初回に「信頼されていないデベロッパ」と出たら、iPhone の
   「設定 > 一般 > VPN とデバイス管理」で信頼する

プロジェクトは毎回生成し直すので、Team の選択を残すには `App/Config/Local.xcconfig` に
`DEVELOPMENT_TEAM = XXXXXXXXXX` と書く（git には入らない）。
無料の Apple ID で入れたアプリは7日で期限が切れるので、そのときは再度実行する。

シミュレータではカメラを使えないため、代わりにサンプル写真を表示する。

## タスク

| コマンド | 内容 |
| --- | --- |
| `mise run check` | lint・build・test をまとめて実行 |
| `mise run lint` / `format` | swift-format で検査 / 整形 |
| `mise run build` | パッケージと iOS アプリのビルド（Xcode がなければ iOS は飛ばす） |
| `mise run test` | ユニットテスト |
| `mise run open` | Xcode プロジェクトを生成して開く |
| `mise run hooks:install` | push 時に lint・build・test を走らせるフックを登録 |

## 構成

- `Sources/PhotoAppCore/` — 純粋なロジック。構図プリセット、アシスト線の計算、状態遷移、
  コラムの内容。テスト対象
- `Sources/PhotoAppUI/` — SwiftUI の画面と、カメラ・写真保存の実装
- `App/` — iOS アプリ本体。XcodeGen の定義と起動処理だけ

操作は `CameraEvent` として `reduce` に渡り、次の `CameraState` と `CameraEffect` が返る。
カメラなどの副作用は `CameraModel` が `CameraEffect` を受けて実行する。

- 構図を増やす: `CompositionPreset` と `Guide` に追加する（説明と作例は `PersonContent` などのモードごとのファイル）
- コラムを増やす: `Article` に追加する
- 作例を増やす: `Resources/Examples/` に 3:4 の写真を置き、`Example` に追加する（出典は `CREDITS.md`）

## 仕様メモ

- 横スライドで構図、縦スライドで明るさ（±2 EV）を変える。明るさは構図を変えても引き継ぐ
- 写真は縦 3:4（4:3）。センサーが写す範囲をそのまま残す（アシスト線は写らない）
- 基本の倍率は 2 倍。iPhone 16 Pro で拡大せずに撮れるのは 0.5・1・2・5 倍だけなので、推奨はこの中から選ぶ
- 倍率はピンチか 0.5・1・2・5 倍のボタンで変えられる。構図を変えるか、選択中の構図をもう一度押すと推奨の倍率に戻る
- 枠の外側には、写している映像をぼかして敷く。負荷を抑えるため、縮小した映像を1秒に約15回だけ更新する
- ピントは構図の主役の位置に自動で合う。タップするとその位置に固定し、写す場所が大きく変わると自動に戻る
- 料理・人物・風景のモードは、倍率の行の左端で切り替える。起動時は料理。横スライドは今のモードの中だけを動く
- 点線は、倍率の行の右端のボタンで隠せる（グリッドは残る）。構図やモードを変えても、確認画面でも引き継ぐ
- コツは、今のモードの分だけ一覧に出す。どのモードでもボタンを出す
- 被写界深度（ボケ）は未実装
- `Sources/PhotoAppUI/Resources/` 直下の写真は、デザイン画像から切り出した低解像度の仮素材。
  公開前に差し替える
