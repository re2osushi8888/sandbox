import type { DeadLink, InputError, LoginError } from "../domain/errors";
import { type InvitationToken, type SessionToken, UserId } from "../domain/ids";
import { ATTEMPT_LIMIT, ATTEMPT_WINDOW, type GivenLoginId, type GivenPassword, type LoginId, type NewPassword } from "../domain/password";
import { err, ok, type Result } from "../domain/result";
import { shift } from "../domain/time";
import type { SessionsPort } from "../ports/login";
import type { CredentialsPort, LoginAttemptsPort, PasswordsPort } from "../ports/password";
import type { NewId, Now } from "../ports/system";
import type { Admit } from "./invitations";

type Failed<Kind extends LoginError["kind"]> = { readonly kind: Kind };

/** 登録する人を決める。ローカルでは、ログインを付ける前からの帳面があれば、最初に登録した人のものにする */
export const signUp =
  ({ credentials, passwords, admit, claimable, newId, now }: {
    credentials: Pick<CredentialsPort, "register">;
    passwords: Pick<PasswordsPort, "hash">;
    admit: Admit;
    claimable: (invitation: InvitationToken | null) => Promise<UserId | null>;
    newId: NewId;
    now: Now;
  }) =>
  async (
    { loginId, password }: { loginId: LoginId; password: NewPassword },
    invitation: InvitationToken | null,
  ): Promise<Result<UserId, DeadLink | Failed<"signup_closed" | "login_id_taken" | "already_registered">>> => {
    // 重い計算の前に断る。招待の無い人に、ID が使われているかも教えない
    const admission = await admit(invitation);
    if (!admission.ok) return admission;
    const hash = await passwords.hash(password);
    const userId = admission.value.book ?? (await claimable(invitation)) ?? UserId(newId());
    const outcome = await credentials.register(admission.value, { userId, loginId, hash }, now());
    return outcome === "registered" ? ok(userId) : err({ kind: outcome });
  };

/** 確かめる前に1回と数える。同時に何度試しても、上限を超えない */
const mayTry = async (attempts: Pick<LoginAttemptsPort, "count">, now: Now, loginId: GivenLoginId): Promise<boolean> => {
  const at = now();
  return (await attempts.count(loginId, { since: shift(at, -ATTEMPT_WINDOW), now: at })) <= ATTEMPT_LIMIT;
};

/** ID とパスワードを確かめて、誰かを返す。ID が無いことは、パスワード違いと区別させない */
export const checkLogin =
  ({ credentials, attempts, passwords, now }: {
    credentials: Pick<CredentialsPort, "findByLoginId">;
    attempts: LoginAttemptsPort;
    passwords: Pick<PasswordsPort, "verify">;
    now: Now;
  }) =>
  async ({ loginId, password }: { loginId: GivenLoginId; password: GivenPassword }): Promise<Result<UserId, Failed<"too_many_attempts" | "wrong_login">>> => {
    if (!(await mayTry(attempts, now, loginId))) return err({ kind: "too_many_attempts" });
    const credential = await credentials.findByLoginId(loginId);
    // 人がいなくても、先に確かめる。ここで帰ると、速さで ID の有無が分かる
    const right = await passwords.verify(password, credential?.hash ?? null);
    if (!credential || !right) return err({ kind: "wrong_login" });
    await attempts.clear(loginId);
    return ok(credential.userId);
  };

/** ログインしている人が、パスワードを変える。まだ無い人（Google だけの人など）は、ID と一緒に決める */
export const changePassword =
  ({ credentials, attempts, passwords, sessions, now }: {
    credentials: Pick<CredentialsPort, "findByUser" | "attach" | "changeHash">;
    attempts: LoginAttemptsPort;
    passwords: PasswordsPort;
    sessions: Pick<SessionsPort, "endOthers">;
    now: Now;
  }) =>
  async (
    userId: UserId,
    device: SessionToken | null,
    { loginId, current, password }: { loginId: LoginId | null; current: GivenPassword; password: NewPassword },
  ): Promise<Result<null, InputError | Failed<"login_id_fixed" | "too_many_attempts" | "wrong_current_password" | "login_id_taken" | "already_registered">>> => {
    const credential = await credentials.findByUser(userId);
    if (credential) {
      if (loginId) return err({ kind: "login_id_fixed" });
      if (!(await mayTry(attempts, now, credential.loginId))) return err({ kind: "too_many_attempts" });
      if (!(await passwords.verify(current, credential.hash))) return err({ kind: "wrong_current_password" });
      await attempts.clear(credential.loginId);
      await credentials.changeHash(userId, await passwords.hash(password));
    } else {
      if (!loginId) return err({ kind: "empty", label: "ID" });
      const outcome = await credentials.attach({ userId, loginId, hash: await passwords.hash(password) });
      if (outcome !== "registered") return err({ kind: outcome });
    }
    // 知られたかもしれないので、ほかの端末はログアウトさせる
    await sessions.endOthers(userId, device);
    return ok(null);
  };
