import { describe, expect, it } from "vitest";
import { ListId, PlaceId, UserId } from "../domain/ids";
import type { ListName, PlaceList } from "../domain/list";
import { NO_NOTE, NO_REASON, type Place, type PlaceName, startPlace } from "../domain/place";
import { Timestamp } from "../domain/time";
import type { ListsPort } from "../ports/lists";
import type { PlacesPort } from "../ports/places";
import { changeList, chooseLists } from "./lists";

const ME = UserId("me");
const OTHER = UserId("other");
const LIST = ListId("l1");
const PLACE = PlaceId("p1");

/** ME の、空のリスト l1 と場所 p1 がある帳面 */
function book(status: Place["status"] = "went") {
  const details = { name: "喫茶" as PlaceName, note: NO_NOTE, reason: NO_REASON, position: null, area: null, address: null, googleUrl: null, sourceName: null, visitedMonth: null, tags: { genre: [], scene: [] } };
  const place = startPlace({ status, details }, PLACE, Timestamp(new Date("2026-10-01T00:00:00Z")));
  let saved: PlaceList = { id: LIST, name: "東京" as ListName, placeIds: [] };
  const places: Pick<PlacesPort, "find"> = { find: async (owner, id) => (owner === ME && id === PLACE ? place : null) };
  const lists: Pick<ListsPort, "find" | "update" | "choose" | "list"> = {
    find: async (owner, id) => (owner === ME && id === LIST ? saved : null),
    update: async (_, __, change) => void (saved = { ...saved, ...change }),
    choose: async (_, { id }, listIds) => void (saved = { ...saved, placeIds: listIds.includes(LIST) ? [id] : [] }),
    list: async (owner) => (owner === ME ? [saved] : []),
  };
  return { saved: () => saved, change: changeList({ lists }), choose: chooseLists({ places, lists }) };
}

describe("changeList", () => {
  it("changes only the owner's own list", async () => {
    const { change, saved } = book();
    expect(await change(OTHER, LIST, { name: "大阪" as ListName })).toEqual({ ok: false, error: { kind: "not_found", what: "list" } });
    expect(saved().name).toBe("東京");
    expect(await change(ME, LIST, { name: "大阪" as ListName })).toEqual({ ok: true, value: { id: "l1", name: "大阪", placeIds: [] } });
  });
});

describe("chooseLists", () => {
  it("returns all lists with the place in the chosen one", async () => {
    expect(await book().choose(ME, PLACE, [LIST])).toEqual({ ok: true, value: [{ id: "l1", name: "東京", placeIds: ["p1"] }] });
  });

  it("refuses a want, and another person's place, without touching the lists", async () => {
    const want = book("want");
    expect(await want.choose(ME, PLACE, [LIST])).toEqual({ ok: false, error: { kind: "want_cannot_be_listed" } });
    expect(want.saved().placeIds).toEqual([]);
    const went = book();
    expect(await went.choose(OTHER, PLACE, [LIST])).toEqual({ ok: false, error: { kind: "not_found", what: "place" } });
    expect(went.saved().placeIds).toEqual([]);
  });
});
