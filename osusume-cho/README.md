# おすすめ帳

行った場所（写真と一言メモ）を記録して、友達に見せるための小さなアプリ。
最終的に Cloudflare Workers で動かす想定で、いまは Mac のローカルだけで動く。
サーバー側（API、友達リンク、教えてリンク、検索、MCP）は一通りそろっている。画面は別に作る。仕様は [docs/design.md](docs/design.md)。

- Worker 1 つ（Hono の API と React の画面を同じ Worker から配信）
- データは D1、写真は R2（どちらもローカルのエミュレーション。クラウドには何も作らない）
- 写真は、元（長辺 1600px）のほかに一覧用の小さな版（長辺 640px、おおむね 80KB 未満）も持つ。タイルや一覧は小さな版、詳細は元の写真を読む

## セットアップ

```sh
mise run setup   # 依存インストール、.dev.vars 作成、D1 マイグレーション、サンプルデータ投入
mise run dev     # http://localhost:5173
```

`setup` は何度実行しても同じ状態になる。

ログインを何度も試すときは、`.dev.vars` に `TEST_LOGIN=1` を足して開発サーバーを起動し直すと、ログイン画面に「テスト用: ユーザー1〜3」が出る（開発サーバーだけ。詳しくは [docs/design.md](docs/design.md) の「テスト用のログイン」）。

| タスク | 内容 |
| --- | --- |
| `mise run dev` | この Mac の localhost だけで起動 |
| `mise run lan` | 同じ Wi-Fi の端末から開けるように起動（URL を表示） |
| `mise run migrate` | まだ適用していないマイグレーションを適用する（`dev` / `lan` の前にも自動で走る）。データがあれば先に `backups/<日時>-before-migrate/` へ取る |
| `mise run test` | 速いテスト（Workers ランタイム上の本物のローカル D1 / R2 と、Node 上の小さなテスト。鍵の判定・データ置き場の安全確認・送る条件・フォームの差分）。本物の wrangler を起こす smoke テストは `mise run check` で走る |
| `mise run lint` | コードの決まりの検査（oxlint。React のルール・アクセシビリティ・TanStack Query・このアプリ独自の決まり。自作ルールは `lint/`、理由と直し方は [docs/react.md](docs/react.md)） |
| `mise run check` | 型チェック + lint + テスト |
| `mise run make-small-photos` | 【1回だけ】一覧用の小さな写真が無い、いまの写真に小さな版を作る（`sips` を使う。何度実行しても同じ。開発サーバーは止めてから） |
| `mise run remove-samples` | 【サンプル】のデータだけを消す（自分のデータはそのまま） |
| `mise run backup` | ローカルの D1 / R2 を `$OSUSUME_DATA_DIR/backups/<日時>/` にコピー。動かしたままでも取れる（行があって中身が無い状態は写さず、確かめて、だめなら取り直す） |
| `mise run restore <フォルダ名>` | バックアップで `state/` を置き換える。開発サーバーは止めてから。いまの状態は先に `backups/<日時>-before-restore/` へ退避する。古いバックアップには、足りないマイグレーションを適用する |
| `mise run reset --yes` | ローカルの D1 / R2（`state/` だけ）を**全部**消して入れ直す。自分で登録した場所も消えるので `--yes` が要る。消す前に自動で `backups/` へ取る。開発サーバーは止めてから |

### データの置き場

ローカルの D1 / R2 は worktree の外、`~/Library/Application Support/osusume-cho/` に置く（worktree を消してもデータは残る）。

| 場所 | 中身 |
| --- | --- |
| `…/osusume-cho/state/` | D1 と R2 の本体（`v3/d1`、`v3/r2`）。Vite のプラグイン（`persistState`）も、`wrangler --persist-to` も、seed / reset / backup も、同じここを見る |
| `…/osusume-cho/backups/<日時>/` | バックアップ（写真つき）。`restore` で戻す |

別の場所にしたいときは、環境変数 `OSUSUME_DATA_DIR` を指定して `mise run …` を実行する（既定値は `mise.toml` の `[env]`）。
パスに空白が入るので、シェルで使うときは `"$OSUSUME_DATA_DIR"` と引用符で囲む。`rm` するのは、この置き場の直下の
`state` / `state.restoring` / `backups/*` だけ（絶対パスでない・浅すぎる・ホームそのものの場所は断る）。
以前の `.wrangler/state/` があれば、初回の `mise run …` が置き場へ移し、元は `.wrangler/state.moved-to-app-support` に残す
（中身を確かめたら消してよい）。

## iPhone で試す

1. Mac と iPhone を同じ Wi-Fi につなぐ。
2. `mise run lan` を実行する。表示された `http://<ホスト名>.local:5173` を iPhone の Safari で開く。
   開けなければ、一緒に表示される IP アドレスの URL を使う。
3. 初回は macOS が「node のネットワーク接続を許可しますか」と聞くので許可する。
4. 終わったら Ctrl+C で止める。

**`lan` が表示するのは鍵付きの URL**。一度開いた端末は覚えるので、次からは鍵なしで開ける。鍵がない端末から使えるのは
友達用の画面（`/b/…`、`/q/…`）と、その API、画面を動かす静的なファイルだけで（`/mcp` は AI のキーがあれば通る）、自分用の API・
`/src/worker/*`・`/migrations`・`/seed`・`/docs`・設定ファイルは 403 になる（`owner-gate.ts`。許可するものを列挙する方式）。
鍵なしで通すのは、この Mac 自身（`Host` が `localhost` / `127.0.0.1`）から、プロキシのヘッダ
（`X-Forwarded-*`、`X-Real-IP`、`Forwarded`、`CF-Connecting-IP`、`CF-Ray`）が付いていないときだけ。トンネルやリバースプロキシの
向こうからは、Mac の中から来たように見えても鍵が要る。鍵は `.owner-key`（git 管理外）。
変えたいときはこのファイルを消して起動し直す。通信は暗号化されないので、信頼できる Wi-Fi で使う。
Vite の Local Explorer（D1 の中身を丸ごと返す機能）は `vite.config.ts` で切ってある。

## フォルダ

| 場所 | 中身 |
| --- | --- |
| `src/worker/` | Worker（Hono）。`domain/` 型と決まり（IO なし）、`ports/` IO の型、`usecases/` 手順、`io/` D1・R2・fetch の実装（SQL はここだけ）、`http/` ルートと失敗の返し方、`wiring/` 機能ごとの組み立て、`index.ts` 入口の守りと全体の組み立て。書き方は [docs/backend.md](docs/backend.md)。友達への公開条件は `io/d1SharedBook.ts` に 1 か所だけある |
| `src/client/` | React の画面 |
| `src/shared/` | Worker と画面で共有する型 |
| `migrations/` | D1 のマイグレーション |
| `seed/` | サンプルデータ（【サンプル】12 件）の投入と、`photos/` の JPEG（`make-photos.mjs` で作り直せる。`<名前>-s.jpg` は一覧用の小さな版で、`small.ts` が `sips` で作る） |
| テスト | `src/shared/`・`src/client/lib/`・`src/worker/domain/` の純粋な関数は、実装ファイルの末尾に `if (import.meta.vitest)` で書く。それ以外は隣の `<実装ファイル名>.test.ts`。サーバー側で共有する道具だけ `src/worker/testing/`（決まりは [CLAUDE.md](CLAUDE.md)） |
| `scripts/` | `data.ts`（置き場の準備・移行・backup / restore / reset。判断と手順は `data-core.ts`） |

`worker-configuration.d.ts` は `pnpm types` で生成した型。`wrangler.jsonc` を変えたら再生成する。

## サンプルデータ

【サンプル】12 件（行った・友達みんな 7、行った・自分だけ 2、行きたい 3）、リスト 3 つ、写真 22 枚、友達リンク 1 本、質問 1 件。

- `mise run setup`: **場所が 1 件も無く、サンプルを消したこともないときだけ**入れる。自分のデータがあるとき、
  `remove-samples` のあとは、何度実行しても戻らない（消したことは `state/.samples-settled` で覚える）。
- `mise run seed`: 明示的に入れ直す（場所があっても、消したあとでも入る）。
- `mise run reset --yes`: `state/` ごと消して、入れ直す。

友達リンクと質問のトークンは、**初めて入れたときに作る乱数**（リポジトリには固定の値を置かない）。2 回目以降の `seed` は
同じトークンのまま。URL は `mise run seed` の最後に表示される（あとから見るには、自分の画面の「友達」タブ）。

サンプルは固定の id（`sample-…`）で入れる。`seed` はその id の行だけを入れ直し、自分で足した行には触らない。
**サンプルだけ消すには `mise run remove-samples`**（自分の場所、友達リンク、質問、写真は残る。サンプルの質問に答えて
できた場所も残り、質問との結び付きだけ外れる）。サンプルの写真は `seed/photos/` にコミット済みで、seed に Chrome は要らない。
画像を作り直したいときだけ `node seed/make-photos.mjs`（Mac の Google Chrome と `sips` を使う）。小さな版だけなら `node seed/small.ts`。

## AI とつなぐ

1. アプリの設定の「AIとつなぐ」でキーを作る。画面に、つなぎ方（Claude のアプリ・Web、Claude Code、コーディングエージェント向けの文）が出る。キーが出るのはこのときだけ。
2. AI に「渋谷でカフェを3つ探して、おすすめ帳に入れて」のように頼む。

AI が足すのは「行きたい」（自分だけ）。登録ずみの場所を直せるのは、そのキーに許可したときだけで、一言・理由・公開範囲・写真は変えられず、削除もできない。

このフォルダの `.mcp.json` を使うときは、キーを環境変数 `OSUSUME_MCP_KEY` に入れて Claude Code を開く（キーはファイルに書かない）。`http://localhost:5173/mcp` は、この Mac で動く AI だけが使える。

プロジェクトを一時の場所（`/tmp` など）に写して動かすときは、`OSUSUME_DATA_DIR` を別の場所にする。本物のデータを指していると、何も開かずに止まる。

## 外へ出る通信

店の検索と、ピンの位置の住所調べ（`GET /api/owner/search`、`/locate`）、Google ログインが外へ出る。検索はOpenStreetMap の Nominatim（1 秒に 1 回まで、結果は D1 に 30 日保存、
User-Agent は `osusume-cho-local-dev`）と、Google マップの短縮リンクのリダイレクト（Google のホストにだけ）。

## ログイン

ID とパスワードでログインする。初めて開いたときは「はじめて使う」から登録する。**最初に登録した人のものに、いま Mac にある帳面がなる。**
パスワードを忘れたら `mise run clear-login`（帳面はそのままで、登録し直せる）。

### Google ログインを足す（使うときだけ）

Google ログインを使うには、[Google Cloud](https://console.cloud.google.com/auth/clients) で OAuth クライアント（ウェブ アプリケーション）を作り、
「承認済みのリダイレクト URI」に `http://localhost:5173/api/auth/google/callback` を入れて、ID とシークレットを `.dev.vars` の
`GOOGLE_CLIENT_ID` と `GOOGLE_CLIENT_SECRET` に書き、開発サーバーを起動し直す。Mac の `http://localhost:5173` で開いたときだけボタンが出る
（Google が LAN のアドレスに戻れないため）。ID でログインしたまま設定の「Googleアカウントをつなぐ」を押すと、同じ帳面に Google でも入れる。

`APP_ENV` が `local` でも `production` でもなければ、`/api/*` はすべて 403 を返す。`/mcp` は個人のキーで通す。自分用の API と `/mcp` は、`Origin` がこのサーバーと違うリクエストも断る（ほかのサイトのページから叩かせない）。
この値は `.dev.vars`（git 管理外。`.dev.vars.example` からコピーされる）だけに置き、
`wrangler.jsonc` には書かない。うっかりデプロイしても、何も公開されないようにするため。
