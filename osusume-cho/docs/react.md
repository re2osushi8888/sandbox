# 画面（React）の書き方

画面のコード（`src/client/`）を書き換える人・AI 向けの短い手引き。「lint」は `mise run lint` が自動で見張る決まり、「判断」は人が考える決まり。
終わる前に `mise run check`（型・lint・テスト）を通す。設定は `.oxlintrc.json`、このアプリだけの決まりは `lint/`。

## React の基本（lint が見張る）

1. **描画の中は純粋に**。同じ props・state なら同じ画面。描画の中で乱数・時刻・ref の読み書き・外の変数の書き換えをしない（`react/purity`・`refs`・`globals`）。理由: React は描画を何度もやり直す。
2. **props / state を直接書き換えない**。新しい値を作って `setState`（`react/immutability`）。
3. **Hook は最上位だけ**。if・ループ・早期 return の後に置かない（`react/rules-of-hooks`）。
4. **effect の依存配列は正直に**（`react/exhaustive-deps`）。足りないと古い値を読む。「毎回変わる関数だから外したい」ときは `useEffectEvent`（effect の中で最新の関数を読む）か、`lib/latest.ts` の `useLatest`（イベントやタイマーから最新の値を読む）を使う。
5. **effect の中で同期的に `setState` しない**（`react/set-state-in-effect`）。計算で出せる値は state に持たず描画の中で計算する。props で変わる state は、`key` を変えて作り直すか、描画の中で直す（`SearchBox.tsx` の例）。
6. **コンポーネントを描画の中で定義しない**（`react/static-components`）。state が毎回消える。
7. `dangerouslySetInnerHTML` 禁止、`<button>` には `type`、`target="_blank"` には `rel`（`react/no-danger` ほか）。友達の言葉（`reason`）を HTML として出さない。
8. アクセシビリティ（`jsx-a11y`）。クリックできる `div` を作らず `button` にする。画像には `alt`。どうしても `div` なら `role` とキーボード操作を付ける。

## 判断が要ること（lint は見ない）

- **effect は「外の世界と合わせる」ときだけ**（地図、タイマー、`addEventListener`、`document.title`）。ボタンを押した結果の処理は、effect ではなくイベントハンドラに書く。
- **データの取得は TanStack Query**。`useQuery` の `queryKey` には、`queryFn` が使う値を全部入れる（`@tanstack/query/exhaustive-deps`）。`QueryClient` は描画の外で1回だけ作る。`useQuery` の結果は分割代入で `...rest` を使わない。
- 新しく `useMemo` / `useCallback` を足す前に、本当に遅いか確かめる。足すなら理由をコメントに書く。
- 状態は「URL → サーバーのデータ（Query）→ 画面の state」の順に置き場所を探す。URL に入れるものは `lib/nav.ts`。
- 画面の文言は `i18n/` の辞書に日本語と英語で書く（足し方は [design.md](design.md) の「言語」）。エラーは「何が起きたか」と「どうすればよいか」を書く。

## このアプリだけの決まり（lint が見張る）

| 決まり | 理由 |
| --- | --- |
| 通信（`fetch` など）は `lib/api.ts` だけ（`osusume/no-direct-network`） | 401・エラーの形・キャンセルを1か所で揃える |
| `localStorage` などは `lib/device.ts` の `store` だけ（`no-direct-storage`） | 書けない環境での失敗を1か所で受ける |
| `history` / `location` の書き換えは `lib/nav.ts` だけ（`no-direct-navigation`）。戻るは `goBack()` | 積んだ履歴の数と「戻る」の見張りがずれる |
| `src/client` から `src/worker` を読まない。逆も同じ（`layer-imports`） | 鍵や SQL がブラウザへ届かないように |
| 日本語を直接書かず、辞書から `t.…` で読む（`no-japanese-text`） | 英語の画面に日本語が残る |
| `t` はファイルの最上位で読まない（`no-top-level-text`） | 言語を替えても古い文のまま残る |
| `eslint-disable` には規則名と理由（`-- 理由`）を書く（`disable-needs-reason`） | 緑にするためだけに消さない。直せるならコードを直す |

使われなくなった `disable` は `mise run lint` が報告する。worker 側の決まりは [backend.md](backend.md)。

## 注意

- **lint を黙らせて通さない**。まず直す。直せない本当の理由があるときだけ、その行に `// oxlint-disable-next-line 規則名 -- 理由`。
- ルールを足す・直すときは `lint/rules.test.ts` に「通る例・通らない例」を足す。

## React Compiler（まだ入れていない）

`babel-plugin-react-compiler` 1.0.0 を試した結果、ビルドは 0.55 秒 → 約 1.5 秒、`index` の JS は 347 kB → 384 kB（gzip 105 → 120 kB、約 +14%）。小さな画面では得が小さく、手書きの `useMemo` が少ないので、いまは入れない。lint は Compiler と同じ規則を見ているので、入れたくなったときに直す所は少ない。

## 出典

- [Rules of React](https://react.dev/reference/rules)
- [You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect)
- [eslint-plugin-react-hooks の規則一覧](https://react.dev/reference/eslint-plugin-react-hooks)
- [useEffectEvent](https://react.dev/reference/react/useEffectEvent)
- [React Compiler の導入](https://react.dev/learn/react-compiler/installation)
- [TanStack Query の ESLint プラグイン](https://tanstack.com/query/v5/docs/eslint/eslint-plugin-query)
- [oxlint の JS プラグイン](https://oxc.rs/docs/guide/usage/linter/js-plugins.html)、[自作ルール](https://oxc.rs/docs/guide/usage/linter/writing-js-plugins.html)
