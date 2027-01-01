import { describe, expect, it } from "vitest";
import { PlaceId, UserId } from "../domain/ids";
import type { PhotoKey, StoredPhoto } from "../domain/photo";
import { NO_NOTE, NO_REASON, type Place, placeName, type PlaceDetails, type PlaceName } from "../domain/place";
import { Timestamp } from "../domain/time";
import type { PhotoStoragePort } from "../ports/photos";
import type { PlacesPort } from "../ports/places";
import { addPlace, changePlace, removePlace } from "./places";

const ME = UserId("me");
const OTHER = UserId("other");
const ID = PlaceId("p1");

const nameOf = (raw: string): PlaceName => {
  const parsed = placeName(raw);
  if (!parsed.ok) throw new Error("テストの値が決まりに合わない");
  return parsed.value;
};
const details: PlaceDetails = {
  name: nameOf("喫茶"),
  note: NO_NOTE,
  reason: NO_REASON,
  position: null,
  area: null,
  address: null,
  googleUrl: null,
  sourceName: null,
  visitedMonth: null,
  tags: { genre: [], scene: [] },
};

/** D1 と R2 の代わりに、メモリに持つ。files は R2 に残っている写真のキー */
function memory(photos: StoredPhoto[], files: string[]) {
  const rows = new Map<PlaceId, { owner: UserId; place: Place }>();
  const stored = new Set(files);
  const mine = (owner: UserId, id: PlaceId) => {
    const row = rows.get(id);
    return row?.owner === owner ? row.place : null;
  };
  const places: Pick<PlacesPort, "find" | "add" | "update" | "remove"> = {
    find: async (owner, id) => mine(owner, id),
    add: async (owner, place) => void rows.set(place.id, { owner, place }),
    update: async (owner, id, { details: { tags, ...changed }, move }) => {
      const place = mine(owner, id);
      if (move && (place?.status !== move.from.status || place.visibility !== move.from.visibility)) return "stale";
      if (place) rows.set(id, { owner, place: { ...(move?.to ?? place), ...changed, tags: { ...place.tags, ...tags } } });
      return "saved";
    },
    remove: async (owner, id) => (mine(owner, id) && rows.delete(id) ? photos : null),
  };
  const photoStorage: Pick<PhotoStoragePort, "remove"> = { remove: async (keys) => keys.forEach((key) => stored.delete(key)) };
  return { places, photoStorage, files: () => [...stored] };
}

/** ME の場所 p1 が1つある帳面。作ったのは 2026-10-01、いまは 2026-10-02 */
async function book(status: Place["status"], photos: StoredPhoto[] = [], files: string[] = []) {
  const io = memory(photos, files);
  const added = await addPlace({ ...io, newId: () => "p1", now: () => Timestamp(new Date("2026-10-01T00:00:00Z")) })(ME, { status, details });
  return {
    added,
    files: io.files,
    saved: () => io.places.find(ME, ID),
    change: changePlace({ ...io, now: () => Timestamp(new Date("2026-10-02T00:00:00Z")) }),
    remove: removePlace(io),
  };
}

describe("addPlace", () => {
  it("returns the saved place, private even when already visited", async () => {
    const { added, saved } = await book("went");
    expect(added).toMatchObject({ ok: true, value: { id: "p1", name: "喫茶", status: "went", visibility: "private", wentAt: "2026-10-01T00:00:00.000Z" } });
    expect(await saved()).toMatchObject({ id: "p1", name: "喫茶", status: "went", visibility: "private", wentAt: "2026-10-01T00:00:00.000Z" });
  });
});

describe("changePlace", () => {
  it("changes the details and the state together", async () => {
    const { change, saved } = await book("want");
    expect(await change(ME, ID, { details: { name: nameOf("新しい名前") }, sharing: { status: "went" } })).toMatchObject({
      ok: true,
      value: { name: "新しい名前", status: "went", visibility: "private", wentAt: "2026-10-02T00:00:00.000Z" },
    });
    expect(await saved()).toMatchObject({ name: "新しい名前", status: "went", visibility: "private", wentAt: "2026-10-02T00:00:00.000Z" });
  });

  it("leaves the state alone when only details are written", async () => {
    const { change, saved } = await book("went");
    await change(ME, ID, { details: { name: nameOf("新しい名前") }, sharing: null });
    expect(await saved()).toMatchObject({ name: "新しい名前", status: "went", visibility: "private", wentAt: "2026-10-01T00:00:00.000Z" });
  });

  it("saves nothing, not even the details, when the move is refused", async () => {
    const { change, saved } = await book("want");
    expect(await change(ME, ID, { details: { name: nameOf("新しい名前") }, sharing: { visibility: "friends" } })).toEqual({ ok: false, error: { kind: "want_cannot_be_shared" } });
    expect(await saved()).toMatchObject({ name: "喫茶", status: "want", visibility: "private" });
  });

  it("treats another person's place as missing", async () => {
    const { change, saved } = await book("want");
    expect(await change(OTHER, ID, { details: { name: nameOf("新しい名前") }, sharing: { status: "went" } })).toEqual({ ok: false, error: { kind: "not_found", what: "place" } });
    expect(await saved()).toMatchObject({ name: "喫茶", status: "want" });
  });
});

describe("changePlace と、ほかの操作が重なったとき", () => {
  /** 公開した場所への変更で、読んだ直後に1回だけ other が割り込む */
  async function interrupted(other: (change: ReturnType<typeof changePlace>) => Promise<unknown>, times = 1) {
    const io = memory([], []);
    await addPlace({ ...io, newId: () => "p1", now: () => Timestamp(new Date("2026-10-01T00:00:00Z")) })(ME, { status: "went", details });
    const now = () => Timestamp(new Date("2026-10-02T00:00:00Z"));
    const plain = changePlace({ ...io, now });
    await plain(ME, ID, { details: {}, sharing: { visibility: "friends" } });
    let left = times;
    const find: PlacesPort["find"] = async (owner, id) => {
      const place = await io.places.find(owner, id);
      if (left > 0) {
        left--;
        await other(plain);
      }
      return place;
    };
    return { change: changePlace({ places: { ...io.places, find }, now }), saved: () => io.places.find(ME, ID) };
  }

  it("does not make the place public again after it was made private", async () => {
    const { change, saved } = await interrupted((plain) => plain(ME, ID, { details: {}, sharing: { visibility: "private" } }));
    expect(await change(ME, ID, { details: {}, sharing: { status: "went" } })).toMatchObject({ ok: true, value: { visibility: "private" } });
    expect(await saved()).toMatchObject({ status: "went", visibility: "private" });
  });

  it("gives up without writing when the state keeps changing", async () => {
    let shared = true;
    const { change, saved } = await interrupted((plain) => {
      shared = !shared;
      return plain(ME, ID, { details: {}, sharing: { visibility: shared ? "friends" : "private" } });
    }, Infinity);
    expect(await change(ME, ID, { details: { name: nameOf("新しい名前") }, sharing: { status: "went" } })).toEqual({ ok: false, error: { kind: "place_changed" } });
    expect(await saved()).toMatchObject({ name: "喫茶" });
  });
});

describe("removePlace", () => {
  const photos: StoredPhoto[] = [
    { key: "a.jpg" as PhotoKey, smallKey: "a-s.jpg" as PhotoKey, contentType: "image/jpeg" },
    { key: "b.jpg" as PhotoKey, smallKey: null, contentType: "image/jpeg" },
  ];
  const files = ["a.jpg", "a-s.jpg", "b.jpg", "another-place.jpg"];

  it("removes the place and its photos in both sizes, and no other photo", async () => {
    const { remove, saved, files: left } = await book("went", photos, files);
    expect(await remove(ME, ID)).toEqual({ ok: true, value: null });
    expect(await saved()).toBeNull();
    expect(left()).toEqual(["another-place.jpg"]);
  });

  it("removes nothing when the place is another person's", async () => {
    const { remove, saved, files: left } = await book("went", photos, files);
    expect(await remove(OTHER, ID)).toEqual({ ok: false, error: { kind: "not_found", what: "place" } });
    expect(await saved()).toMatchObject({ id: "p1" });
    expect(left()).toEqual(["a.jpg", "a-s.jpg", "b.jpg", "another-place.jpg"]);
  });
});
