import type { ListId, ListToken } from "./ids";
import type { Timestamp } from "./time";

/** リスト1つだけを、ログインしていない人にも見せるリンク。あるのは使えるものだけ（止めると消える） */
export interface ListLink {
  readonly listId: ListId;
  readonly token: ListToken;
  readonly createdAt: Timestamp;
}
