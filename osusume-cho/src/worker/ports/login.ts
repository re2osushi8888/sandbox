import type { SessionToken, UserId } from "../domain/ids";
import type { Account, DisplayName, Session } from "../domain/login";
import type { StoredPhoto } from "../domain/photo";
import type { Timestamp } from "../domain/time";

export interface AccountsPort {
  readonly find: (id: UserId) => Promise<Account | null>;
  readonly rename: (id: UserId, name: DisplayName) => Promise<void>;
  /** その人の帳面にある写真、全部 */
  readonly photosOf: (id: UserId) => Promise<StoredPhoto[]>;
  /** その人の帳面とログインを全部消す。写真の中身は、呼んだ側が消す */
  readonly remove: (id: UserId) => Promise<void>;
  /** どれかの方法で入れるようになっているか */
  readonly hasLogin: (id: UserId) => Promise<boolean>;
}

export interface SessionsPort {
  /** 始める。前のセッション（replacing）と、期限の切れたものは消す */
  readonly start: (session: Session, options: { readonly replacing: SessionToken | null; readonly now: Timestamp }) => Promise<void>;
  /** 期限内のものだけ */
  readonly find: (token: SessionToken, now: Timestamp) => Promise<Session | null>;
  /** missing は、ログアウトや退会で消えていたとき。Cookie をもどさない */
  readonly extend: (token: SessionToken, expiresAt: Timestamp) => Promise<"extended" | "missing">;
  readonly end: (token: SessionToken) => Promise<void>;
  /** keep が null なら、全部終わらせる */
  readonly endOthers: (id: UserId, keep: SessionToken | null) => Promise<void>;
}
