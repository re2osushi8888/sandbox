import type { FriendId, FriendToken, PlaceId, UserId } from "../domain/ids";
import type { ReceivedLink } from "../domain/receivedBook";
import type { Timestamp } from "../domain/time";

export interface Receipt {
  readonly linkId: FriendId;
  readonly senderId: UserId;
  readonly token: FriendToken;
  readonly now: Timestamp;
  /** いま見えている場所 */
  readonly seen: readonly PlaceId[];
}

export interface ReceivedPort {
  /** 使えるリンク。止めたものと無いものは、どちらも null */
  readonly linkByToken: (token: FriendToken) => Promise<{ readonly linkId: FriendId; readonly senderId: UserId } | null>;
  /** 受け取りを覚える。同じ人の分は、まとめて「開いた」にする */
  readonly save: (viewer: UserId, receipt: Receipt) => Promise<void>;
  /** 受け取ったときのトークンのまま、止められていないものだけ。token は、そのいまのトークン */
  readonly live: (viewer: UserId) => Promise<(ReceivedLink & { readonly token: FriendToken })[]>;
  /** そのリンクを送った人の分を、まとめて外す */
  readonly removeSender: (viewer: UserId, linkId: FriendId) => Promise<void>;
}
