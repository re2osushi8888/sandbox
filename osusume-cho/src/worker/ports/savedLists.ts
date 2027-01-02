import type { ListId, PlaceId, UserId } from "../domain/ids";
import type { PlaceMemo, SavedList, SavedMemo } from "../domain/savedList";
import type { Timestamp } from "../domain/time";

/** どれも viewer 自身の分だけを読み書きする */
export interface SavedListsPort {
  /** 保存した順の新しいものから */
  readonly list: (viewer: UserId) => Promise<SavedList[]>;
  readonly find: (viewer: UserId, listId: ListId) => Promise<SavedList | null>;
  /** もう保存してあれば、トークンのハッシュだけを替える（メモは残る） */
  readonly save: (viewer: UserId, listId: ListId, tokenHash: string, now: Timestamp) => Promise<void>;
  /** 保存していなければ何もしない。次の2つも同じ */
  readonly setMemo: (viewer: UserId, listId: ListId, memo: SavedMemo) => Promise<void>;
  readonly setPlaceMemo: (viewer: UserId, listId: ListId, memo: PlaceMemo) => Promise<void>;
  readonly removePlaceMemo: (viewer: UserId, listId: ListId, placeId: PlaceId) => Promise<void>;
  /** メモも消える */
  readonly remove: (viewer: UserId, listId: ListId) => Promise<void>;
}
