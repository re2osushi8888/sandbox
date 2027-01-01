import type { FriendLink, LiveLink, RevokedLink } from "../domain/friendLink";
import type { FriendId, FriendToken, UserId } from "../domain/ids";
import type { Timestamp } from "../domain/time";

export interface FriendLinksPort {
  /** 新しい順 */
  readonly list: (owner: UserId) => Promise<FriendLink[]>;
  readonly add: (owner: UserId, link: LiveLink) => Promise<void>;
  /** もう止めてあれば、最初に止めた日時のまま */
  readonly revoke: (owner: UserId, id: FriendId, now: Timestamp) => Promise<RevokedLink | null>;
  /** 古いトークンはすぐ使えなくなる。止めていたリンクは、また使えるようになる */
  readonly reissue: (owner: UserId, id: FriendId, token: FriendToken) => Promise<LiveLink | null>;
  /** 使えるリンクを作った人。止めたものと無いものは、どちらも null */
  readonly ownerOf: (token: FriendToken) => Promise<UserId | null>;
}
