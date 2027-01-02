import type { ListId, PlaceId } from "./ids";
import type { PlaceName } from "./place";
import { type ParsedBy, text } from "./values";

export const savedMemo = text("メモ", 2000);
/** 受け取った人の「自分のメモ」。書いた本人にだけ見せる */
export type SavedMemo = ParsedBy<typeof savedMemo>;

export interface PlaceMemo {
  readonly placeId: PlaceId;
  /** 書いたときの場所の名前。場所が見えなくなっても、何のメモか分かるように */
  readonly name: PlaceName;
  readonly memo: SavedMemo;
}

/** 保存したリスト。中身は持たない */
export interface SavedList {
  readonly listId: ListId;
  readonly tokenHash: string;
  readonly memo: SavedMemo;
  readonly placeMemos: readonly PlaceMemo[];
}
