import type { DeadLink } from "../domain/errors";
import type { GoogleProfile } from "../domain/google";
import type { UserId } from "../domain/ids";
import type { Admission } from "../domain/invitation";
import type { Result } from "../domain/result";
import type { Timestamp } from "../domain/time";

export interface GoogleAccountsPort {
  /** つないである人を探し、メールとアイコンを新しくする */
  readonly find: (profile: GoogleProfile) => Promise<UserId | null>;
  /** 人がまだ無ければ作ってからつなぐ。空の名前だけ、Google の名前で埋める */
  readonly link: (id: UserId, profile: GoogleProfile, now: Timestamp) => Promise<"linked" | "already_linked">;
  /** 同時に2回来ても1人だけ作る。返すのは、実際にその Google アカウントを持つ人。招待があれば一緒に使い、作れなければ減らさない */
  readonly add: (admission: Admission, id: UserId, profile: GoogleProfile, now: Timestamp) => Promise<Result<UserId, DeadLink>>;
}

/** ログインを始めたブラウザの Cookie に持たせ、戻ってきたときに照らし合わせる値 */
export interface GoogleAttempt {
  readonly state: string;
  readonly nonce: string;
  readonly verifier: string;
}

/** 設定（ID とシークレット）が無ければ、この口そのものが無い */
export interface GoogleSignInPort {
  readonly authorizeUrl: (attempt: GoogleAttempt, redirectUri: string) => Promise<string>;
  /** 確かめられなければ null（理由はログに残す） */
  readonly profile: (code: string, attempt: GoogleAttempt, redirectUri: string) => Promise<GoogleProfile | null>;
}
