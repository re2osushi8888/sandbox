import type { Context } from "hono";
import type { DomainError, NotFound } from "../domain/errors";

/** 本文を読むところで起きる失敗と、入口で断るとき */
export type RequestError = { readonly kind: "not_json" | "broken_json" | "body_too_large" | "login_required" | "forbidden" };
export type Failure = DomainError | RequestError;

type Status = 400 | 401 | 403 | 404 | 409 | 413 | 429 | 502;
type Answer<E> = readonly [Status, (error: E) => string];

const WHAT: Record<NotFound["what"], string> = { place: "場所", list: "リスト", photo: "写真", friend: "友達", question: "質問" };

// 失敗と、状態コード・画面にそのまま出せる文の対応。ここの1か所だけ。
// 失敗の種類を増やすと、ここに書くまで型が通らない
const ANSWERS: { [Kind in Failure["kind"]]: Answer<Extract<Failure, { kind: Kind }>> } = {
  // 入口
  login_required: [401, () => "login_required"],
  forbidden: [403, () => "forbidden"],
  not_json: [400, () => "Content-Type は application/json にしてください"],
  broken_json: [400, () => "JSON として読み取れませんでした"],
  body_too_large: [413, () => "送るデータが大きすぎます"],

  // 入力
  not_text: [400, ({ label }) => `${label}は文字で入力してください`],
  empty: [400, ({ label }) => `${label}を入力してください`],
  unspecified: [400, ({ label }) => `${label}を指定してください`],
  bad_shape: [400, ({ label }) => `${label}の形式が正しくありません`],
  too_long: [400, ({ label, max }) => `${label}は${max}文字までです`],
  not_a_choice: [400, ({ label, choices }) => `${label}は ${choices.join(" / ")} のどれかにしてください`],
  out_of_range: [400, ({ label, min, max }) => `${label}は ${min} から ${max} の数字にしてください`],
  tags_not_list: [400, ({ label }) => `${label}のタグは配列で送ってください`],
  too_many_tags: [400, ({ label, max }) => `${label}のタグは${max}個までです`],
  unknown_field: [400, ({ name }) => `「${name}」は指定できません`],
  bad_ids: [400, ({ max }) => `id の配列（${max}件まで）で送ってください`],
  not_boolean: [400, () => "true か false で指定してください"],
  not_google_link: [400, () => "Google マップの https のリンクだけ登録できます"],
  bad_month: [400, () => "行った時期は 2026-05 のように年と月で入力してください"],
  half_position: [400, () => "緯度と経度は両方入力するか、両方空にしてください"],
  position_required: [400, () => "場所の緯度と経度を送ってください"],
  status_required: [400, () => "「行った」か「行きたい」を選んでください"],
  no_changes: [400, () => "変更する項目がありません"],

  // 場所・リスト・写真
  not_found: [404, ({ what }) => `この${WHAT[what]}が見つかりません`],
  want_cannot_be_shared: [400, () => "「行きたい」の場所は友達に見せられません"],
  share_after_went: [400, () => "「行った」にしたあとで、友達への公開を選んでください"],
  place_changed: [409, () => "ほかの操作と重なって保存できませんでした。もう一度試してください"],
  want_cannot_be_listed: [400, () => "リストに入れられるのは「行った」の場所だけです"],
  not_jpeg_type: [400, () => "JPEG の画像だけ送れます"],
  not_jpeg: [400, () => "JPEG の画像ではありません"],
  unreadable_jpeg: [400, () => "JPEG として読み取れない画像です"],
  jpeg_has_location: [400, () => "写真に撮影位置の情報が残っています。端末側で JPEG に描き直してから送ってください"],
  photo_too_large: [413, () => "写真は5MBまでです"],
  small_photo_too_large: [413, () => "小さな写真は300KBまでです"],
  too_many_photos: [400, () => "写真は1か所に10枚までです"],

  // 友達リンクと質問。止めた・期限切れ・存在しない・非公開を区別させないため、全部この応答にする
  dead_link: [404, () => "not_found"],
  answers_full: [409, () => "この質問はもう回答がいっぱいです"],
  searches_used_up: [429, () => "この質問で検索できる回数の上限に達しました。地図を押してピンを置くか、店名だけで送ってください。"],

  // ログイン
  bad_login_id: [400, () => "IDは、半角の英数字と _ . - で、3〜30文字にしてください"],
  password_too_short: [400, () => "パスワードは8文字以上にしてください"],
  password_too_long: [400, () => "パスワードが長すぎます"],
  signup_closed: [403, () => "いまは新しく登録できません"],
  login_id_taken: [409, () => "そのIDはもう使われています。別のIDにしてください"],
  already_registered: [409, () => "登録はもう済んでいます。画面を読み込み直してください"],
  too_many_attempts: [429, () => "何度も間違えたため、いまは試せません。15分ほど待ってください"],
  wrong_login: [400, () => "IDかパスワードが違います"],
  wrong_current_password: [400, () => "いまのパスワードが違います"],
  login_id_fixed: [400, () => "IDは変えられません"],

  // 検索
  link_too_long: [400, () => "リンクが長すぎます"],
  link_not_google: [400, () => "Google マップの https のリンクだけ読み取れます"],
  map_unavailable: [502, () => "地図の検索につながりませんでした。しばらくしてからもう一度試すか、地図を押してピンを置いて登録してください。"],
};

export function answerOf(failure: Failure): { status: Status; message: string } {
  // kind で引いた行は必ずその kind の失敗を受け取るが、TypeScript はこの対応を追えない
  const [status, message] = ANSWERS[failure.kind] as Answer<Failure>;
  return { status, message: message(failure) };
}

export function failed(c: Context, failure: Failure): Response {
  const { status, message } = answerOf(failure);
  return c.json({ error: message }, status);
}
