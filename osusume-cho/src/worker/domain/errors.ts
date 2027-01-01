import { err, ok, type Result } from "./result";

// 起こると分かっている失敗の一覧。ここには「何が起きたか」だけを書き、
// 状態コードと日本語の文は http/failure.ts の表が決める

/** 入力が決まりに合わない。label は画面の項目名 */
export type InputError =
  | { readonly kind: "not_text" | "empty" | "unspecified" | "bad_shape"; readonly label: string }
  | { readonly kind: "too_long"; readonly label: string; readonly max: number }
  | { readonly kind: "not_a_choice"; readonly label: string; readonly choices: readonly string[] }
  | { readonly kind: "out_of_range"; readonly label: string; readonly min: number; readonly max: number }
  | { readonly kind: "tags_not_list"; readonly label: string }
  | { readonly kind: "too_many_tags"; readonly label: string; readonly max: number }
  | { readonly kind: "unknown_field"; readonly name: string }
  | { readonly kind: "bad_ids"; readonly max: number }
  | { readonly kind: "not_boolean" | "not_google_link" | "bad_month" | "half_position" | "position_required" | "status_required" | "no_changes" };

/** 自分の帳面に無い。ほかの人のものも、無いのと同じ */
export interface NotFound<What extends string = "place" | "list" | "photo" | "friend" | "question"> {
  readonly kind: "not_found";
  readonly what: What;
}

/** 読んだものが無ければ（null）、not_found にする */
export const found = <const What extends NotFound["what"], T>(what: What, value: T | null): Result<T, NotFound<What>> =>
  value === null ? err({ kind: "not_found", what }) : ok(value);

export type SharingError = { readonly kind: "want_cannot_be_shared" | "share_after_went" };
/** 読んでから書くまでの間に、ほかの操作が状態を変え続けた */
export type PlaceChanged = { readonly kind: "place_changed" };
export type ListError = { readonly kind: "want_cannot_be_listed" };

export type JpegError = { readonly kind: "not_jpeg" | "unreadable_jpeg" | "jpeg_has_location" };
export type PhotoError = JpegError | { readonly kind: "not_jpeg_type" | "photo_too_large" | "small_photo_too_large" } | TooManyPhotos;
export type TooManyPhotos = { readonly kind: "too_many_photos" };

/** 止めた・期限切れ・締め切り・存在しない。友達には、どれなのかを言わない */
export type DeadLink = { readonly kind: "dead_link" };
export type AnswersFull = { readonly kind: "answers_full" };
export type SearchesUsedUp = { readonly kind: "searches_used_up" };

export type LoginInputError = { readonly kind: "bad_login_id" | "password_too_short" | "password_too_long" };
export type LoginError = {
  readonly kind: "signup_closed" | "login_id_taken" | "already_registered" | "too_many_attempts" | "wrong_login" | "wrong_current_password" | "login_id_fixed";
};

export type SearchInputError = { readonly kind: "link_too_long" | "link_not_google" };
export type MapUnavailable = { readonly kind: "map_unavailable" };
export type SearchError = InputError | SearchInputError | MapUnavailable;

export type DomainError =
  | InputError
  | NotFound
  | SharingError
  | PlaceChanged
  | ListError
  | PhotoError
  | DeadLink
  | AnswersFull
  | SearchesUsedUp
  | LoginInputError
  | LoginError
  | SearchInputError
  | MapUnavailable;
