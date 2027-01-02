import type { ListId, PlaceId, UserId } from "../domain/ids";
import type { Timestamp } from "../domain/time";

/** AI がリストに入れた結果。waiting は、友達に見えるので持ち主の確認を待つ */
export type ListAddition = "added" | "already" | "waiting" | "missing";

export interface AiListEntry {
  readonly listId: ListId;
  readonly placeId: PlaceId;
  /** 入れたキーの名前 */
  readonly by: string;
}

export interface ProposalsPort {
  /** AI がリストに入れる。友達に見えるかの確認と書き込みは1つのトランザクション。リストが無ければ null */
  readonly add: (owner: UserId, listId: ListId, placeIds: readonly PlaceId[], by: string, now: Timestamp) => Promise<ListAddition[] | null>;
  /** waiting は確認待ち、added は AI が入れてまだ持ち主が直していないもの */
  readonly list: (owner: UserId) => Promise<{ readonly waiting: AiListEntry[]; readonly added: AiListEntry[] }>;
  /** 認めると、リストの最後に入る */
  readonly accept: (owner: UserId, listId: ListId, placeId: PlaceId) => Promise<"accepted" | "missing">;
  readonly reject: (owner: UserId, listId: ListId, placeId: PlaceId) => Promise<"rejected" | "missing">;
}
