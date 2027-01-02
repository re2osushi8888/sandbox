import type { DeadLink } from "../domain/errors";
import type { GoogleProfile } from "../domain/google";
import { type InvitationToken, type SessionToken, UserId } from "../domain/ids";
import { ok, type Result } from "../domain/result";
import type { GoogleAccountsPort } from "../ports/google";
import type { SessionsPort } from "../ports/login";
import type { NewId, Now } from "../ports/system";
import type { Admit } from "./invitations";

/** Google のアカウントに対応する人。初めてなら、ログイン中の人か持ち主のいない帳面につなぎ、どちらも無ければ新しく作る（招待が要るのは、ここだけ） */
export const userOfGoogle =
  ({ googleAccounts, sessions, claimable, admit, newId, now }: {
    googleAccounts: GoogleAccountsPort;
    sessions: Pick<SessionsPort, "find">;
    claimable: (invitation: InvitationToken | null) => Promise<UserId | null>;
    admit: Admit;
    newId: NewId;
    now: Now;
  }) =>
  async (profile: GoogleProfile, device: SessionToken | null, invitation: InvitationToken | null): Promise<Result<UserId, DeadLink | { readonly kind: "signup_closed" }>> => {
    const known = await googleAccounts.find(profile);
    if (known) return ok(known);

    const loggedIn = device && (await sessions.find(device, now()));
    const target = loggedIn?.userId ?? (await claimable(invitation));
    if (target && (await googleAccounts.link(target, profile, now())) === "linked") return ok(target);

    const admission = await admit(invitation);
    if (!admission.ok) return admission;
    return googleAccounts.add(admission.value, admission.value.book ?? UserId(newId()), profile, now());
  };
