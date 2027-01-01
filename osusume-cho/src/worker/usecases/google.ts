import type { GoogleProfile } from "../domain/google";
import { type SessionToken, UserId } from "../domain/ids";
import { signupOpen, type Stage } from "../domain/login";
import { err, ok, type Result } from "../domain/result";
import type { GoogleAccountsPort } from "../ports/google";
import type { SessionsPort } from "../ports/login";
import type { NewId, Now } from "../ports/system";

/** Google のアカウントに対応する人。初めてなら、ログイン中の人か持ち主のいない帳面につなぎ、どちらも無ければ新しく作る */
export const userOfGoogle =
  ({ googleAccounts, sessions, claimable, stage, newId, now }: {
    googleAccounts: GoogleAccountsPort;
    sessions: Pick<SessionsPort, "find">;
    claimable: () => Promise<UserId | null>;
    stage: Stage;
    newId: NewId;
    now: Now;
  }) =>
  async (profile: GoogleProfile, device: SessionToken | null): Promise<Result<UserId, { readonly kind: "signup_closed" }>> => {
    const known = await googleAccounts.find(profile);
    if (known) return ok(known);

    const loggedIn = device && (await sessions.find(device, now()));
    const target = loggedIn?.userId ?? (await claimable());
    if (target && (await googleAccounts.link(target, profile, now())) === "linked") return ok(target);

    if (!signupOpen(stage)) return err({ kind: "signup_closed" });
    return ok(await googleAccounts.add(UserId(newId()), profile, now()));
  };
