import type { ListId, ListToken, UserId } from "../domain/ids";
import type { ListLink } from "../domain/listLink";
import type { Timestamp } from "../domain/time";

export interface ListLinksPort {
  /** 新しい順 */
  readonly list: (owner: UserId) => Promise<ListLink[]>;
  /** もうあれば、token と now は使わず、前のリンクを返す。自分のリストでなければ null */
  readonly create: (owner: UserId, listId: ListId, token: ListToken, now: Timestamp) => Promise<ListLink | null>;
  /** 無くても成功。自分のリストでなければ何もしない */
  readonly remove: (owner: UserId, listId: ListId) => Promise<void>;
  /** そのリストの、いまのリンク。保存した人が、保存したときのリンクかを確かめる。止めたものと無いものは null */
  readonly linkOf: (listId: ListId) => Promise<{ owner: UserId; token: ListToken } | null>;
  /** 使えるリンクの持ち主とリスト。止めたものと無いものは、どちらも null */
  readonly targetOf: (token: ListToken) => Promise<{ owner: UserId; listId: ListId } | null>;
}
