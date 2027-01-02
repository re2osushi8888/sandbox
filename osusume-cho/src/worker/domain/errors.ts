import { err, ok, type Result } from "./result";

// 起こると分かっている失敗の一覧。ここには「何が起きたか」だけを書き、
// 状態コードと日本語の文は http/failure.ts の表が決める

/** 画面の項目名。足したら、http/failure.ts の英語の表にも書く */
export type FieldLabel =
  | "店名" | "一言" | "理由" | "エリア" | "住所" | "教えてくれた人" | "緯度" | "経度" | "Google マップのリンク" | "状態" | "公開範囲" | "場所" | "リンク"
  | "ラベル" | "ジャンル" | "シーン" | "リスト" | "リストの名前"
  | "友達の名前" | "お名前" | "質問" | "操作" | "メモ"
  | "名前" | "ID" | "パスワード" | "新しいパスワード" | "IDとパスワード"
  | "検索する言葉" | "リクエスト" | "id"
  | "キーの名前" | "件数";

/** 入力が決まりに合わない。label は画面の項目名 */
export type InputError =
  | { readonly kind: "not_text" | "empty" | "unspecified" | "bad_shape"; readonly label: FieldLabel }
  | { readonly kind: "too_long"; readonly label: FieldLabel; readonly max: number }
  | { readonly kind: "not_a_choice"; readonly label: FieldLabel; readonly choices: readonly string[] }
  | { readonly kind: "out_of_range"; readonly label: FieldLabel; readonly min: number; readonly max: number }
  | { readonly kind: "tags_not_list"; readonly label: FieldLabel }
  | { readonly kind: "too_many_tags"; readonly label: FieldLabel; readonly max: number }
  | { readonly kind: "unknown_field"; readonly name: string }
  | { readonly kind: "bad_ids"; readonly max: number }
  | { readonly kind: "not_boolean" | "not_google_link" | "bad_month" | "half_position" | "position_required" | "status_required" | "no_changes" };

/** 自分の帳面に無い。ほかの人のものも、無いのと同じ */
export interface NotFound<What extends string = "place" | "list" | "photo" | "friend" | "question" | "invitation" | "key"> {
  readonly kind: "not_found";
  readonly what: What;
}

/** 読んだものが無ければ（null）、not_found にする */
export const found = <const What extends NotFound["what"], T>(what: What, value: T | null): Result<T, NotFound<What>> =>
  value === null ? err({ kind: "not_found", what }) : ok(value);

export type SharingError = { readonly kind: "want_cannot_be_shared" | "share_after_went" };
/** 読んでから書くまでの間に、ほかの操作が状態を変え続けた */
export type PlaceChanged = { readonly kind: "place_changed" };

export type JpegError = { readonly kind: "not_jpeg" | "unreadable_jpeg" | "jpeg_has_location" };
export type PhotoError = JpegError | { readonly kind: "not_jpeg_type" | "photo_too_large" | "small_photo_too_large" } | TooManyPhotos | PhotoLimitError;
export type TooManyPhotos = { readonly kind: "too_many_photos" };
/** 1人の枚数の上限と、全員の分を合わせた容量の上限 */
export type PhotoLimitError = { readonly kind: "photo_limit"; readonly max: number } | { readonly kind: "storage_full" };

/** 止めた・期限切れ・締め切り・存在しない。友達には、どれなのかを言わない */
export type DeadLink = { readonly kind: "dead_link" };
export type AnswersFull = { readonly kind: "answers_full" };
export type SearchesUsedUp = { readonly kind: "searches_used_up" };

export type LoginInputError = { readonly kind: "bad_login_id" | "password_too_short" | "password_too_long" };
export type LoginError = {
  readonly kind: "signup_closed" | "login_id_taken" | "already_registered" | "too_many_attempts" | "wrong_login" | "wrong_current_password" | "login_id_fixed";
};

export type ApiKeyError = { readonly kind: "too_many_keys" };

export type SearchInputError = { readonly kind: "link_too_long" | "link_not_google" };
export type MapUnavailable = { readonly kind: "map_unavailable" };
export type SearchError = InputError | SearchInputError | MapUnavailable;

export type DomainError =
  | InputError
  | NotFound
  | SharingError
  | PlaceChanged
  | PhotoError
  | DeadLink
  | AnswersFull
  | SearchesUsedUp
  | LoginInputError
  | LoginError
  | ApiKeyError
  | SearchInputError
  | MapUnavailable;
