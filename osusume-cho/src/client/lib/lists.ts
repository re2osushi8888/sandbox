import type { PlaceList } from "../../shared/types";
import type { AnyPlace } from "./filter";

/** リストの中の場所を、並び順のまま取り出す。消えた場所は飛ばす */
export function placesIn(list: PlaceList, places: AnyPlace[]): AnyPlace[] {
  const byId = new Map(places.map((p) => [p.id, p]));
  return list.placeIds.flatMap((id) => {
    const p = byId.get(id);
    return p ? [p] : [];
  });
}

if (import.meta.vitest) {
  const { expect, it } = import.meta.vitest;

  const place = (id: string, extra = {}) => ({ id, ...extra }) as AnyPlace;

  it("keeps the list order with 行った and 行きたい mixed, and skips places that are gone", () => {
    const places = [place("a", { status: "went" }), place("b", { status: "went" }), place("w", { status: "want" })];
    expect(placesIn({ id: "l", name: "東京", placeIds: ["b", "gone", "w", "a"] }, places).map((p) => p.id)).toEqual(["b", "w", "a"]);
  });
}
