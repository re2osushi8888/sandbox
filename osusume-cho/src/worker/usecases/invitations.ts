import type { DeadLink, LoginError, NotFound } from "../domain/errors";
import { InvitationId, InvitationToken, type UserId } from "../domain/ids";
import { type Admission, type Invitation, invitationEnd, type InviteName } from "../domain/invitation";
import { LOCAL_BOOK, signupOpen, type Stage } from "../domain/login";
import { err, ok, type Result } from "../domain/result";
import type { InvitationsPort } from "../ports/invitations";
import type { NewId, NewToken, Now } from "../ports/system";

/** トークンを返すのは、この1回だけ */
export const issueInvitation =
  ({ invitations, newId, newToken, now }: { invitations: Pick<InvitationsPort, "add">; newId: NewId; newToken: NewToken; now: Now }) =>
  async (inviter: UserId, name: InviteName): Promise<{ invitation: Invitation; token: InvitationToken }> => {
    const at = now();
    const token = InvitationToken(newToken());
    const invitation: Invitation = { id: InvitationId(newId()), name, createdAt: at, expiresAt: invitationEnd(at), usedAt: null };
    await invitations.add(inviter, invitation, token);
    return { invitation, token };
  };

export const cancelInvitation =
  ({ invitations }: { invitations: Pick<InvitationsPort, "cancel"> }) =>
  async (inviter: UserId, id: InvitationId): Promise<Result<null, NotFound<"invitation">>> =>
    (await invitations.cancel(inviter, id)) === "cancelled" ? ok(null) : err({ kind: "not_found", what: "invitation" });

/** 新しく登録してよいか。どのログイン方法も、人を作る前にここを通る */
export const admit =
  ({ invitations, stage, now }: { invitations: Pick<InvitationsPort, "findLive">; stage: Stage; now: Now }) =>
  async (token: InvitationToken | null): Promise<Result<Admission, DeadLink | { readonly kind: LoginError["kind"] & "signup_closed" }>> => {
    if (token === null) return signupOpen(stage) ? ok({ invitation: null, book: null } as Admission) : err({ kind: "signup_closed" });
    const invitation = await invitations.findLive(token, now());
    if (!invitation) return err({ kind: "dead_link" });
    return ok({ invitation: token, book: invitation.opens === "owner_book" ? LOCAL_BOOK : null } as Admission);
  };
export type Admit = ReturnType<typeof admit>;
