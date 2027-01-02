import { regionOf } from "../../shared/region";
import { ListId, PlaceId } from "./ids";
import type { PlaceList } from "./list";
import { type Address, NO_NOTE, type Place, type Reason, type SourceName, type Want, type WentPrivate, type WentShared } from "./place";
import { Timestamp } from "./time";

type Hidden = "reason" | "sourceName" | "wentAt" | "createdAt";

/**
 * 友達の画面に使う場所。「自分だけ」と「行きたい」は、型が合わないので入れられない。
 * 友達に返さない項目も、持っているだけで型が合わなくなる（はじめから読まない。address は県と市を読むためだけ）
 */
export type SharedPlace = Omit<WentShared, Hidden> & { readonly [Key in Hidden]?: never };

/** リストのリンクでだけ見える「行きたい」。理由と「教えてくれた人」は持てない（ほかの友達のことや言葉が入る） */
export type ListedWant = Omit<Want, Hidden> & { readonly [Key in Hidden]?: never };
export type ListedPlace = SharedPlace | ListedWant;

/** 友達に見える場所だけが入ったリスト。1つも無いリストは、あることも知らせないので、型として書けない */
export interface SharedList extends PlaceList {
  readonly placeIds: readonly [PlaceId, ...PlaceId[]];
}
export const hasPlaces = (list: PlaceList): list is SharedList => list.placeIds.length > 0;

export interface SharedBook {
  readonly ownerName: string;
  /** 行った日の新しい順 */
  readonly places: readonly SharedPlace[];
  readonly lists: readonly SharedList[];
}

/** リスト1つのリンク（/l/:token）から見えるもの。帳面のほかの中身は持てない */
export interface SharedListBook {
  readonly ownerName: string;
  readonly list: SharedList;
  /** リストの順。友達の帳面と違って、「行きたい」も入る */
  readonly places: readonly ListedPlace[];
}

/**
 * 友達の場所を、見た人の「行きたい」にする。写すのは、友達の画面で見えているものだけ（住所は県と市まで。写真は写さない）。
 * 持ち主の一言は「友達がくれた言葉」なので、note ではなく reason に入れる
 */
export function wantFromShared(place: ListedPlace, ownerName: string, id: PlaceId, now: Timestamp): Want {
  const { pref, city } = regionOf(place.address);
  return {
    id,
    status: "want",
    visibility: "private",
    name: place.name,
    note: NO_NOTE,
    // 一言と理由、名前と「教えてくれた人」は、上限が同じか広いので、そのまま入る
    reason: place.note as string as Reason,
    position: place.position,
    area: place.area,
    address: pref ? (`${pref}${city ?? ""}` as Address) : null,
    googleUrl: place.googleUrl,
    sourceName: ownerName ? (ownerName as SourceName) : null,
    visitedMonth: null,
    tags: place.tags,
    photoIds: [],
    createdAt: now,
  };
}

if (import.meta.vitest) {
  const { expect, expectTypeOf, it } = import.meta.vitest;

  it("copies only what the friend page shows, as a private want", () => {
    const shared = {
      id: PlaceId("theirs"), status: "went", visibility: "friends", name: "喫茶", note: "窓ぎわがいい", position: { lat: 35.2, lon: 139 }, area: "箱根",
      address: "神奈川県足柄下郡箱根町元箱根80-1", googleUrl: "https://maps.app.goo.gl/x", visitedMonth: "2026-02", tags: { genre: ["カフェ"], scene: ["朝"] }, photoIds: ["photo"],
    } as unknown as SharedPlace;
    const now = Timestamp(new Date("2026-10-01T00:00:00Z"));
    expect(wantFromShared(shared, "アリス", PlaceId("mine"), now)).toEqual({
      id: "mine", status: "want", visibility: "private", name: "喫茶", note: "", reason: "窓ぎわがいい", position: { lat: 35.2, lon: 139 }, area: "箱根",
      address: "神奈川県箱根町", googleUrl: "https://maps.app.goo.gl/x", sourceName: "アリス", visitedMonth: null, tags: { genre: ["カフェ"], scene: ["朝"] }, photoIds: [],
      createdAt: "2026-10-01T00:00:00.000Z",
    });
    // 県を読めない住所は、友達にも見えないので写さない
    expect(wantFromShared({ ...shared, address: "元箱根80-1" as Address }, "", PlaceId("mine"), now)).toMatchObject({ address: null, sourceName: null });
  });

  it("has no type for a private place, a want, or the items friends must not get", () => {
    expectTypeOf<WentPrivate>().not.toExtend<SharedPlace>();
    expectTypeOf<Want>().not.toExtend<SharedPlace>();
    expectTypeOf<Place>().not.toExtend<SharedPlace>();
    // 公開した場所でも、理由などを持ったままでは渡せない
    expectTypeOf<WentShared>().not.toExtend<SharedPlace>();
    expectTypeOf<Omit<WentShared, Hidden>>().toExtend<SharedPlace>();
    expectTypeOf<Omit<WentShared, Exclude<Hidden, "reason">>>().not.toExtend<SharedPlace>();
    expectTypeOf<PlaceList>().not.toExtend<SharedList>();
    // リストのリンクの「行きたい」も、理由と「教えてくれた人」は持てない
    expectTypeOf<Want>().not.toExtend<ListedWant>();
    expectTypeOf<Omit<Want, Hidden>>().toExtend<ListedWant>();
    expectTypeOf<Omit<Want, Exclude<Hidden, "sourceName">>>().not.toExtend<ListedWant>();
  });

  it("does not count a list without places as shared", () => {
    const list = { id: ListId("l"), name: "東京" as PlaceList["name"] };
    expect(hasPlaces({ ...list, placeIds: [] })).toBe(false);
    expect(hasPlaces({ ...list, placeIds: [PlaceId("p")] })).toBe(true);
  });
}
