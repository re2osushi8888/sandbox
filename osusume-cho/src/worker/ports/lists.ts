import type { ListId, UserId } from "../domain/ids";
import type { ListChange, NewList, PlaceList } from "../domain/list";
import type { Went } from "../domain/place";

export interface ListsPort {
  /** 新しい順 */
  readonly list: (owner: UserId) => Promise<PlaceList[]>;
  readonly find: (owner: UserId, id: ListId) => Promise<PlaceList | null>;
  /** 無い場所、ほかの人の場所、「行きたい」の場所は入らない。update も同じ */
  readonly add: (owner: UserId, list: NewList) => Promise<void>;
  /** placeIds を書けば、中身を丸ごと入れ替える */
  readonly update: (owner: UserId, id: ListId, change: ListChange) => Promise<void>;
  /** 中の場所は残る */
  readonly remove: (owner: UserId, id: ListId) => Promise<"removed" | "missing">;
  /** 場所を入れるリストを選び直す。新しく入れるリストでは最後に並び、もう入っているリストの順番は変えない */
  readonly choose: (owner: UserId, place: Went, listIds: readonly ListId[]) => Promise<void>;
}
