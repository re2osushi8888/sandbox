import type { InvitationId, InvitationToken, UserId } from "../domain/ids";
import type { Invitation, LiveInvitation } from "../domain/invitation";
import type { Timestamp } from "../domain/time";

export interface InvitationsPort {
  /** 新しい順 */
  readonly list: (inviter: UserId) => Promise<Invitation[]>;
  readonly add: (inviter: UserId, invitation: Invitation, token: InvitationToken) => Promise<void>;
  /** 使われていないものを消す。もう使われたものと無いものは、どちらも missing */
  readonly cancel: (inviter: UserId, id: InvitationId) => Promise<"cancelled" | "missing">;
  /** 使った・期限切れ・取り消した・存在しないは、どれも null。使うのは、人を作る口が同じ batch で行う */
  readonly findLive: (token: InvitationToken, now: Timestamp) => Promise<LiveInvitation | null>;
}
