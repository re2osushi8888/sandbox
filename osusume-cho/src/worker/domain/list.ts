import type { ListId, PlaceId } from "./ids";
import type { Timestamp } from "./time";
import { type ParsedBy, text } from "./values";

export const listName = text("リストの名前", 40, { min: 1 });
export type ListName = ParsedBy<typeof listName>;

/** placeIds の順に 1, 2, 3… と並ぶ。入れられるのは「行った」（Went）の場所だけ */
export interface PlaceList {
  readonly id: ListId;
  readonly name: ListName;
  readonly placeIds: readonly PlaceId[];
}
export interface NewList extends PlaceList {
  readonly createdAt: Timestamp;
}
export type ListChange = Partial<Pick<PlaceList, "name" | "placeIds">>;
