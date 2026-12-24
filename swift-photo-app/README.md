# PhotoApp

macOS 向けの最小限のカメラアプリ（SwiftUI + AVFoundation）。ライブプレビューを表示し、
シャッターボタン（またはスペースキー）で撮影した写真を JPEG で `~/Pictures/PhotoApp/` に保存する。

## 必要なもの

- macOS 14 以降、カメラ付きの Mac
- Swift 6 ツールチェーン（Command Line Tools で可）
- [mise](https://mise.jdx.dev/)（`mise install` で lefthook などをインストール）

Xcode は不要。SwiftPM でビルドし、`scripts/bundle.sh` で `.app` を組み立てる
（カメラ権限ダイアログを出すには `.app` 形式である必要があるため）。

## 使い方

```sh
cd swift-photo-app
mise install
mise run run      # build/PhotoApp.app を作成して起動
```

## タスク

| コマンド | 内容 |
| --- | --- |
| `mise run lint` | swift-format で検査（`--strict`） |
| `mise run format` | swift-format で整形 |
| `mise run build` | `swift build` |
| `mise run test` | `swift test`（Swift Testing） |
| `mise run check` | lint・build・test をまとめて実行 |
| `mise run app` | リリースビルドして `build/PhotoApp.app` を作成 |
| `mise run run` | `.app` を作成して起動 |
| `mise run hooks:install` | リポジトリに lefthook の pre-push フックを登録 |

## git hook（lefthook）

リポジトリ直下の `lefthook.yml` で、`swift-photo-app/` 配下に変更がある push のときだけ
`lint` → `build` → `test` を実行する。CI は使わない。

```sh
mise run hooks:install
```

## 構成

- `Sources/PhotoAppCore/` — 写真の保存ロジック（UI 非依存、テスト対象）
- `Sources/PhotoApp/` — SwiftUI のアプリ本体とカメラ制御
- `Tests/PhotoAppCoreTests/` — ユニットテスト
- `scripts/bundle.sh` — `.app` の組み立てとアドホック署名
- `Info.plist` — バンドル情報とカメラ利用目的（`NSCameraUsageDescription`）

## 既知の制限

- SwiftLint は Xcode（完全版）に含まれる sourcekitd を必要とするため未導入。
  `.swiftlint.yml` は Xcode を入れたあとに使う想定で置いてある。
- 撮影・保存の実機動作はカメラのある Mac で手動確認が必要（ユニットテストは保存ロジックのみ）。
