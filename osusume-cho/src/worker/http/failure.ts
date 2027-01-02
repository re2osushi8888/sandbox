import type { Context } from "hono";
import type { DomainError, FieldLabel, NotFound } from "../domain/errors";

/** 本文を読むところで起きる失敗と、入口で断るとき */
export type RequestError = { readonly kind: "not_json" | "broken_json" | "body_too_large" | "server_error" | "login_required" | "forbidden" | "key_required" | "rate_limited" };
export type Failure = DomainError | RequestError;

type Status = 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 502;
type Say<E> = (error: E) => string;
/** 状態コード、日本語の文、英語の文 */
type Answer<E> = readonly [Status, Say<E>, Say<E>];

const WHAT: Record<NotFound["what"], string> = { place: "場所", list: "リスト", photo: "写真", friend: "友達", question: "質問", invitation: "招待", key: "キー" };

/** 項目名の英語。文の途中では小文字にする */
const LABELS: Record<FieldLabel, string> = {
  店名: "The place name", 一言: "The note", 理由: "The reason", エリア: "The area", 住所: "The address", 教えてくれた人: "The person who told you", 緯度: "Latitude", 経度: "Longitude", "Google マップのリンク": "The Google Maps link", 状態: "The status", 公開範囲: "The sharing setting", 場所: "The place", リンク: "The link",
  ラベル: "A label", ジャンル: "Type", シーン: "“Good for”", リスト: "The list", リストの名前: "The list name",
  友達の名前: "Your friend’s name", お名前: "Your name", 質問: "The question", 操作: "The action", メモ: "The note",
  名前: "Your name", ID: "An ID", パスワード: "A password", 新しいパスワード: "A new password", IDとパスワード: "An ID and password",
  キーの名前: "The key name",
  件数: "The count",
  検索する言葉: "Search words", リクエスト: "The request", id: "The id",
};
const inSentence = (label: FieldLabel) => LABELS[label].replace(/^(The|A|An|Your|Search) /, (word) => word.toLowerCase());

/** 画面がそのまま出さない符号。どの言語でも同じ */
const code = (name: string) => [() => name, () => name] as const;

// 失敗と、状態コード・画面にそのまま出せる文の対応。ここの1か所だけ。
// 失敗の種類を増やすと、ここに書くまで型が通らない
const ANSWERS: { [Kind in Failure["kind"]]: Answer<Extract<Failure, { kind: Kind }>> } = {
  // 入口
  login_required: [401, ...code("login_required")],
  key_required: [401, () => "キーが必要です。アプリの設定の「AIとつなぐ」で作ってください", () => "A key is required. Create one in the app: Settings, “Connect an AI”"],
  rate_limited: [429, () => "呼び出しが多すぎます。1分ほど待ってください", () => "Too many requests. Wait about a minute"],
  too_many_keys: [409, () => "キーは10個までです。使わないキーを止めてください", () => "Up to 10 keys. Stop one you no longer use"],
  forbidden: [403, ...code("forbidden")],
  not_json: [400, () => "Content-Type は application/json にしてください", () => "Content-Type must be application/json"],
  broken_json: [400, () => "JSON として読み取れませんでした", () => "Couldn’t read this as JSON"],
  server_error: [500, () => "サーバーでエラーが起きました。もう一度試してください", () => "Something went wrong on our side. Please try again"],
  body_too_large: [413, () => "送るデータが大きすぎます", () => "That’s too much data to send"],

  // 入力
  not_text: [400, ({ label }) => `${label}は文字で入力してください`, ({ label }) => `${LABELS[label]} must be text`],
  empty: [400, ({ label }) => `${label}を入力してください`, ({ label }) => `Please enter ${inSentence(label)}`],
  unspecified: [400, ({ label }) => `${label}を指定してください`, ({ label }) => `${LABELS[label]} is required`],
  bad_shape: [400, ({ label }) => `${label}の形式が正しくありません`, ({ label }) => `${LABELS[label]} isn’t in the right format`],
  too_long: [400, ({ label, max }) => `${label}は${max}文字までです`, ({ label, max }) => `${LABELS[label]} can be up to ${max} characters`],
  not_a_choice: [400, ({ label, choices }) => `${label}は ${choices.join(" / ")} のどれかにしてください`, ({ label, choices }) => `${LABELS[label]} must be one of: ${choices.join(" / ")}`],
  out_of_range: [400, ({ label, min, max }) => `${label}は ${min} から ${max} の数字にしてください`, ({ label, min, max }) => `${LABELS[label]} must be a number from ${min} to ${max}`],
  tags_not_list: [400, ({ label }) => `${label}のラベルは配列で送ってください`, ({ label }) => `${LABELS[label]} labels must be a list`],
  too_many_tags: [400, ({ label, max }) => `${label}のラベルは${max}個までです`, ({ label, max }) => `${LABELS[label]} can have up to ${max} labels`],
  unknown_field: [400, ({ name }) => `「${name}」は指定できません`, ({ name }) => `“${name}” can’t be set`],
  bad_ids: [400, ({ max }) => `id の配列（${max}件まで）で送ってください`, ({ max }) => `Send a list of up to ${max} ids`],
  not_boolean: [400, () => "true か false で指定してください", () => "Must be true or false"],
  not_google_link: [400, () => "Google マップの https のリンクだけ登録できます", () => "Only https links to Google Maps work here"],
  bad_month: [400, () => "行った時期は 2026-05 のように年と月で入力してください", () => "Enter the month as year and month, like 2026-05"],
  half_position: [400, () => "緯度と経度は両方入力するか、両方空にしてください", () => "Enter both latitude and longitude, or leave both empty"],
  position_required: [400, () => "場所の緯度と経度を送ってください", () => "Latitude and longitude are required"],
  status_required: [400, () => "「行った」か「行きたい」を選んでください", () => "Choose “Been” or “Want to go”"],
  no_changes: [400, () => "変更する項目がありません", () => "Nothing to change"],

  // 場所・リスト・写真
  not_found: [404, ({ what }) => `この${WHAT[what]}が見つかりません`, ({ what }) => `This ${what} can’t be found`],
  want_cannot_be_shared: [400, () => "「行きたい」の場所は友達に見せられません", () => "“Want to go” places can’t be shared with friends"],
  share_after_went: [400, () => "「行った」にしたあとで、友達への公開を選んでください", () => "Mark the place as “Been” first, then share it with friends"],
  place_changed: [409, () => "ほかの操作と重なって保存できませんでした。もう一度試してください", () => "This changed while we were saving. Please try again"],
  not_jpeg_type: [400, () => "JPEG の画像だけ送れます", () => "Only JPEG photos can be sent"],
  not_jpeg: [400, () => "JPEG の画像ではありません", () => "This isn’t a JPEG photo"],
  unreadable_jpeg: [400, () => "JPEG として読み取れない画像です", () => "This photo can’t be read as a JPEG"],
  jpeg_has_location: [400, () => "写真に撮影位置の情報が残っています。端末側で JPEG に描き直してから送ってください", () => "This photo still says where it was taken. Convert it on your device and send it again"],
  photo_too_large: [413, () => "写真は5MBまでです", () => "Photos can be up to 5 MB"],
  small_photo_too_large: [413, () => "小さな写真は300KBまでです", () => "Small photos can be up to 300 KB"],
  too_many_photos: [400, () => "写真は1か所に10枚までです", () => "Up to 10 photos per place"],
  photo_limit: [409, ({ max }) => `写真は1人${max}枚までです。使わない写真を消すと、また足せます`, ({ max }) => `You can keep up to ${max} photos. Delete some to add more`],
  storage_full: [409, () => "写真を置く場所がいっぱいのため、いまは写真を足せません", () => "Photo storage is full, so photos can't be added right now"],

  // 友達リンクと質問。止めた・期限切れ・存在しない・非公開を区別させないため、全部この応答にする
  dead_link: [404, ...code("not_found")],
  answers_full: [409, () => "この質問はもう回答がいっぱいです", () => "This question already has all the answers it can take"],
  searches_used_up: [429, () => "この質問で検索できる回数の上限に達しました。地図を押してピンを置くか、店名だけで送ってください。", () => "No more searches for this question. Send just the place name instead."],

  // ログイン
  bad_login_id: [400, () => "IDは、半角の英数字と _ . - で、3〜30文字にしてください", () => "Use 3–30 letters, numbers, or _ . - for the ID"],
  password_too_short: [400, () => "パスワードは8文字以上にしてください", () => "Use at least 8 characters for the password"],
  password_too_long: [400, () => "パスワードが長すぎます", () => "That password is too long"],
  signup_closed: [403, () => "いまは新しく登録できません", () => "New sign-ups are closed right now"],
  login_id_taken: [409, () => "そのIDはもう使われています。別のIDにしてください", () => "That ID is taken. Try another one"],
  already_registered: [409, () => "登録はもう済んでいます。画面を読み込み直してください", () => "You’re already signed up. Please reload the page"],
  too_many_attempts: [429, () => "何度も間違えたため、いまは試せません。15分ほど待ってください", () => "Too many tries. Wait about 15 minutes and try again"],
  wrong_login: [400, () => "IDかパスワードが違います", () => "Wrong ID or password"],
  wrong_current_password: [400, () => "いまのパスワードが違います", () => "Your current password is wrong"],
  login_id_fixed: [400, () => "IDは変えられません", () => "The ID can’t be changed"],

  // 検索
  link_too_long: [400, () => "リンクが長すぎます", () => "That link is too long"],
  link_not_google: [400, () => "Google マップの https のリンクだけ読み取れます", () => "Only https links to Google Maps can be read"],
  map_unavailable: [502, () => "地図の検索につながりませんでした。しばらくしてからもう一度試すか、地図を押してピンを置いて登録してください。", () => "Couldn’t reach the map search. Try again in a moment, or drop a pin on the map instead."],
};

export function answerOf(failure: Failure, lang: "ja" | "en" = "ja"): { status: Status; message: string } {
  // kind で引いた行は必ずその kind の失敗を受け取るが、TypeScript はこの対応を追えない
  const [status, ja, en] = ANSWERS[failure.kind] as Answer<Failure>;
  return { status, message: (lang === "en" ? en : ja)(failure) };
}

/** 画面が英語のときに付けてくる（src/client/lib/api.ts）。無ければ日本語で答える */
const LANG_HEADER = "X-Osusume-Lang";

export function failed(c: Context, failure: Failure): Response {
  const { status, message } = answerOf(failure, c.req.header(LANG_HEADER) === "en" ? "en" : "ja");
  return c.json({ error: message }, status);
}
