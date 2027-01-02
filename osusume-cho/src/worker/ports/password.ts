import type { UserId } from "../domain/ids";
import type { Admission } from "../domain/invitation";
import type { Credential, GivenLoginId, GivenPassword, NewPassword, PasswordHash } from "../domain/password";
import type { Timestamp } from "../domain/time";

/** already_registered は、同時に2回登録したとき（先の1回が通っている） */
export type AttachOutcome = "registered" | "login_id_taken" | "already_registered";
/** dead_link は、招待が使えなくなっていたとき（同時に使った人の、先の1回が通っている） */
export type RegisterOutcome = AttachOutcome | "dead_link";

export interface CredentialsPort {
  readonly findByLoginId: (loginId: GivenLoginId) => Promise<Credential | null>;
  readonly findByUser: (id: UserId) => Promise<Credential | null>;
  /** 人がまだ無ければ一緒に作り、招待があれば使う。途中で失敗したら、人も残らず、招待も減らない */
  readonly register: (admission: Admission, credential: Credential, now: Timestamp) => Promise<RegisterOutcome>;
  /** もういる人に付ける。人は作らない */
  readonly attach: (credential: Credential) => Promise<AttachOutcome>;
  readonly changeHash: (id: UserId, hash: PasswordHash) => Promise<void>;
}

export interface LoginAttemptsPort {
  /** 1回と数えて、since より後の合計を返す。確かめる前に呼ぶので、同時に試しても数え漏れない */
  readonly count: (loginId: GivenLoginId, window: { readonly since: Timestamp; readonly now: Timestamp }) => Promise<number>;
  readonly clear: (loginId: GivenLoginId) => Promise<void>;
}

export interface PasswordsPort {
  readonly hash: (password: NewPassword) => Promise<PasswordHash>;
  /** ID が無いとき（null）も同じだけ計算して false を返す。かかる時間から ID の有無を知られないため */
  readonly verify: (password: GivenPassword, hash: PasswordHash | null) => Promise<boolean>;
}
