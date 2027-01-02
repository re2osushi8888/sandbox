# おすすめ帳

行った場所を記録して友達に見せる小さなアプリ（React 19 + Vite + Cloudflare Worker + D1/R2）。画面は日本語と英語（文言の足し方は [docs/design.md](docs/design.md) の「言語」）。

- 方針（招待制・お金をかけない・誰のためのアプリか）: [docs/policy.md](docs/policy.md)。機能や画面で迷ったら読む
- 仕様と「守ること」: [docs/design.md](docs/design.md)。変える前に読む
- 画面（React）の書き方と lint の決まり: [docs/react.md](docs/react.md)
- worker の置き場・書き方と lint の決まり: [docs/backend.md](docs/backend.md)

## テストの置き場所

- `src/worker/domain/`・`src/shared/`・`src/client/lib/` の小さな純粋な関数は、**実装と同じファイルの末尾**に `if (import.meta.vitest) { const { describe, it, expect } = import.meta.vitest; … }` で書く。中のテストが走るのはこの3か所の `.ts` だけ（ほかに書くと走らないので、lint が断る）
- `scripts/` の判断と手順は `*-core.ts` に置き、口を偽物にして隣で試す。本物の wrangler / sqlite3 を起こすのは `*.smoke.test.ts`（1つのスクリプトに1本まで。`scripts/testing/` の作り置きの D1 をコピーして使う）
- `usecases/`・`io/`・`http/`・画面と、D1 / R2・DOM・大きな見本データが要るものは、隣の `<実装ファイル名>.test.ts`。テストが実装よりずっと長いときも、分けてよい（`domain/` は分けない）

## テストの書き方（AI 向け）

1. 先にテストを書いて、**狙った理由で**落ちるのを見てから直す
2. 外から見える結果（返り値、応答、画面に出るもの）を確かめる。内側の関数が呼ばれたかは確かめない
3. 偽物に置き換えるのは口（IO・時刻・乱数。型は `ports/`）だけ
4. 期待する値は、テストの中に書き下す（実装と同じ計算で作らない）
5. 通すために、テストを弱めたり、飛ばしたり、消したりしない
6. 公開範囲（友達に何が見えるか）とログインは、**わざと実装を壊して**テストが落ちることを確かめる。落ちなければ、テストが足りない

## 終わる前に必ず通す

```sh
mise run check   # 型チェック + lint + 全部のテスト（途中は mise run test。smoke テストを除く速い方）
```

- lint が出したメッセージは、直し方まで日本語で書いてある。コードを直す。`disable` で黙らせない（使うなら `-- 理由` が必須）
- 依存のバージョンは、`^` `~` `latest` を使わず正確な値で固定する
- ローカルの D1 / R2 は worktree の外にある。`OSUSUME_DATA_DIR` を付けずに `reset` などを実行しない
- 開発サーバーは `mise run dev`（ポート 5173）
