import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { PhotoId, PlaceId, UserId } from "../domain/ids";
import { ok } from "../domain/result";
import { d1Photos } from "../io/d1Photos";
import { r2PhotoStorage } from "../io/r2PhotoStorage";
import { insertPhoto, insertPlace, jsonOf, makeCall, resetStorage } from "../testing/helpers";
import { makeJpeg } from "../testing/jpeg";
import { addPhoto, putSmallPhoto } from "../usecases/photos";

resetStorage();
const call = makeCall();
const other = makeCall(undefined, "other");

const FULL = makeJpeg();
const SMALL = makeJpeg();

describe("写真の上限（小さな上限を渡して、本物の D1 と R2 で）", () => {
  const OWNER = UserId("owner");
  const io = () => ({ photos: d1Photos(env.DB), photoStorage: r2PhotoStorage(env.PHOTOS) });
  let n = 0;
  const addWith = (limits: { perUser: number; storedBytes: number }) => {
    const add = addPhoto({ ...io(), newId: () => `limit-${n++}`, limits });
    return (user: string, place: string) => add(UserId(user), PlaceId(place), async () => ok(FULL));
  };
  const kinds = (results: Awaited<ReturnType<ReturnType<typeof addWith>>>[]) => results.map((r) => (r.ok ? "added" : r.error.kind)).sort();
  const sizes = async () => (await env.DB.prepare("SELECT bytes, small_bytes FROM photos ORDER BY id").all<{ bytes: number | null; small_bytes: number }>()).results;
  const places = async (...ids: string[]) => {
    for (const id of ids) await insertPlace({ id, userId: id.startsWith("o-") ? "other" : "owner" });
  };

  it("keeps the per-person count even when sent at once to different places, and gives the room back on delete", async () => {
    await places("a", "b", "o-c");
    const add = addWith({ perUser: 2, storedBytes: 1_000_000 });
    const results = await Promise.all([add("owner", "a"), add("owner", "b"), add("owner", "a"), add("owner", "b")]);
    expect(kinds(results)).toEqual(["added", "added", "photo_limit", "photo_limit"]);
    expect((await env.PHOTOS.list()).objects).toHaveLength(2);
    // ほかの人の枚数は、別に数える
    expect((await add("other", "o-c")).ok).toBe(true);

    const mine = await env.DB.prepare("SELECT ph.id FROM photos ph JOIN places p ON p.id = ph.place_id WHERE p.user_id = 'owner'").first<{ id: string }>();
    await call(`/api/owner/photos/${mine!.id}`, { method: "DELETE" });
    expect((await add("owner", "a")).ok).toBe(true);
  });

  it("stops everyone when the stored total is full, even when sent at once", async () => {
    await places("a", "b", "o-c");
    const add = addWith({ perUser: 10, storedBytes: FULL.length * 2 });
    const results = await Promise.all([add("owner", "a"), add("owner", "b"), add("owner", "a")]);
    expect(kinds(results)).toEqual(["added", "added", "storage_full"]);
    expect(kinds([await add("other", "o-c")])).toEqual(["storage_full"]);
    expect((await env.PHOTOS.list()).objects).toHaveLength(2);
    expect(await sizes()).toEqual([{ bytes: FULL.length, small_bytes: 0 }, { bytes: FULL.length, small_bytes: 0 }]);
  });

  it("counts the small version, and refuses it without leaving an object behind", async () => {
    await places("a");
    const add = addWith({ perUser: 10, storedBytes: FULL.length + 10 });
    const added = await add("owner", "a");
    const id = (added as { value: string }).value;
    const put = (storedBytes: number) => putSmallPhoto({ ...io(), limits: { perUser: 10, storedBytes } })(OWNER, PhotoId(id), async () => ok(SMALL));

    expect(await put(FULL.length + 10)).toEqual({ ok: false, error: { kind: "storage_full" } });
    expect((await env.PHOTOS.list()).objects).toHaveLength(1);
    expect((await put(FULL.length + SMALL.length)).ok).toBe(true);
    expect((await sizes())[0]).toEqual({ bytes: FULL.length, small_bytes: SMALL.length });
    // 大きくならない置き直しは、いっぱいでも通る
    expect((await put(0)).ok).toBe(true);
  });

  it("counts unmeasured photos as the largest, then measures them from R2 on the next upload", async () => {
    await places("a");
    await insertPhoto("old", "a", 0, [1, 2, 3]);
    expect(await io().photos.usage(OWNER)).toEqual({ mine: 1, stored: 5 * 1024 * 1024 + 300 * 1024 });

    expect((await addWith({ perUser: 10, storedBytes: 1000 + FULL.length })("owner", "a")).ok).toBe(true);
    expect(await io().photos.usage(OWNER)).toEqual({ mine: 2, stored: 3 + FULL.length });
  });

  it("tells the screen how many are left, without other people's totals", async () => {
    await places("a");
    await insertPhoto("p1", "a", 0);
    expect(await jsonOf(await call("/api/owner/photo-usage"))).toEqual({ left: 499, warn: false, storageFull: false });
    expect(await jsonOf(await other("/api/owner/photo-usage"))).toEqual({ left: 500, warn: false, storageFull: false });
  });
});
