# worker（サーバー側）の書き方

## 置き場

`src/worker/` の直下に置くのは、入口の `index.ts`（守りを付けて wiring をまとめる）とそのテストだけ。ほかは層ごとに分ける。

| 層 | 書くもの | 書かないもの |
| --- | --- | --- |
| `domain/` | 型、値の検査（`Parser`）、状態の移り変わり、`Result` | IO、Hono、現在時刻 |
| `ports/` | IO の型だけ | 実装、判断 |
| `usecases/` | 業務の流れ。`(使う口) => async (owner, …) => Result`。使う関数だけを `Pick` で受け取る | SQL、状態コード、文言 |
| `io/` | D1・R2・fetch・時計・乱数の実装。`d1Places(db)` のように、口の形の関数の組を返す。SQL はここだけ。持ち主で必ず絞る | 判断 |
| `http/` | ルート、本文の読み取り、JSON への変換 | SQL |
| `wiring/` | io を usecase に、usecase を http に渡す | それ以外 |

例（場所を消す）:

```ts
// usecases/places.ts
export const removePlace =
  ({ places, photoStorage }: { places: Pick<PlacesPort, "remove">; photoStorage: Pick<PhotoStoragePort, "remove"> }) =>
  async (owner: UserId, id: PlaceId): Promise<Result<null, NotFound<"place">>> => { … };

// http/places.ts
const removed = await remove(c.get("userId"), PlaceId(c.req.param("id")));
return removed.ok ? c.json({ ok: true }) : failed(c, removed.error);

// wiring/places.ts
remove: removePlace({ places, photoStorage }),
```

- 起こると分かっている失敗は、投げずに `err({ kind })` で返す。状態コードと文言（日本語と英語）は `http/failure.ts` の表が決める
- 判断の無い操作（読むだけの一覧など）は、usecase を作らず、口をそのまま http に渡す
- 本文は `readBody(c, parse)` で読み、`parse` で domain の型にする。無くてはならない項目も `parse` の中で確かめる
- 写真を返す応答は、友達向けも自分向けも `http/photo.ts` の `photoResponse` を使う

## lint が見張るもの

`mise run lint` が自動で見る。規則は `lint/rules/`、対象は `.oxlintrc.json` の `overrides`。

| 規則 | 見張ること |
| --- | --- |
| `osusume/worker-layers` | import の向き。domain は domain と `src/shared` だけ（パッケージも不可）。usecases は domain・ports・shared だけ（io / http は読まない）。io は usecases / http を読まない。ports は domain と shared だけ。http は io を読まない（つなぐのは `wiring/`）。`wiring/` を読むのは `index.ts` と `wiring/` だけ。`src/worker` 直下に置けるのは `index.ts` と `index.test.ts` だけ |
| `osusume/sql-only-in-io` | SQL の文字列と `.prepare()` は `io/` の中だけ |
| `osusume/sql-needs-user-id` | `io/` で `places` / `lists` / `friends` / `questions` を触る SQL は `user_id` を含める |
| `osusume/core-purity` | domain / usecases で `Date.now()`、引数なしの `new Date()`、`Math.random`、`crypto.randomUUID` / `getRandomValues`、`fetch`、`console` を使わない（`ports/` の型で受け取る） |
| `osusume/core-no-throw` | domain / usecases で `throw` しない。起こりうる失敗は Result の値で返し、`http/` で状況コードにする（実装ファイルの中の `if (import.meta.vitest)` は除く） |

## テストの置き場所

- `domain/`（と `src/shared/`・`src/client/lib/` の小さな純粋な関数）は、**実装と同じファイルの末尾**に書く。`domain/` に `*.test.ts` は置かない

  ```ts
  if (import.meta.vitest) {
    const { describe, it, expect } = import.meta.vitest;
    // …
  }
  ```

- `usecases/`・`io/`・`http/`・画面と、D1 / R2・DOM・大きな見本データが要るものは、隣の `<実装ファイル名>.test.ts`
- `usecases/` のテストは口を偽物にして Node で、`io/`・`http/` のテストは本物の D1 / R2 で動く
- サーバー側で共有する道具は `src/worker/testing/` だけ

lint は `osusume/no-test-file-in-domain`、`osusume/no-insource-test`（上の3か所の `.ts` の外にある `import.meta.vitest`）、`osusume/no-skip-only` で見張る。書き方は [CLAUDE.md](../CLAUDE.md) の「テストの書き方」。

## 例外の書き方

形を合わせるためだけの使わない引数は、`_` で始めれば指摘されない。

例外は、その行の前に理由つきの注釈を書く（理由がない注釈は `osusume/disable-needs-reason` が断る）。

```ts
// oxlint-disable-next-line osusume/sql-needs-user-id -- 友達リンクのトークンで引く公開の入口（user_id はここで分かる）
const live = await db.prepare("SELECT user_id FROM friends WHERE token = ? AND revoked_at IS NULL").bind(token).first();
```

使うのは、トークンで引く入口と、トリガーで持ち主が守られた子の行（写真・タグ・リストの中身）だけ。`.prepare(` のある行の直前に置く。
