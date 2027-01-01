import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { jpegRequest, jsonOf, makeCall, makeJpeg, resetStorage, send } from "./helpers";

resetStorage();
const call = makeCall();

const create = async (body: Record<string, unknown>) => {
  const res = await send(call, "POST", "/api/owner/places", { lat: 35.68, lon: 139.76, ...body });
  return { res, place: res.status === 201 ? await jsonOf(res) : await jsonOf(res) };
};
const patch = (id: string, body: Record<string, unknown>) => send(call, "PATCH", `/api/owner/places/${id}`, body);
const getPlace = async (id: string) =>
  (await jsonOf(await call("/api/owner/places"))).places.find((p: { id: string }) => p.id === id);
const friendIds = async () => (await jsonOf(await call("/api/book"))).places.map((p: { id: string }) => p.id);

describe("場所の追加", () => {
  it("creates a place that starts private, in the OwnerPlace shape", async () => {
    const { res, place } = await create({
      status: "went",
      name: "喫茶ミドリ",
      note: "プリンがうまい",
      reason: "友達が言っていた",
      visitedMonth: "2026-05",
      area: "神保町",
      address: "東京都千代田区神田神保町1-1",
      googleUrl: "https://maps.app.goo.gl/xyz",
      tags: { genre: ["喫茶店"], scene: ["ひとりで"] },
    });
    expect(res.status).toBe(201);
    expect(place).toMatchObject({
      status: "went",
      visibility: "private",
      name: "喫茶ミドリ",
      note: "プリンがうまい",
      reason: "友達が言っていた",
      sourceName: null,
      visitedMonth: "2026-05",
      mapsUrl: "https://maps.app.goo.gl/xyz",
      tags: { genre: ["喫茶店"], scene: ["ひとりで"] },
      photoIds: [],
    });
    expect(await friendIds()).toEqual([]);
  });

  it("cannot be created already visible: visibility is not an accepted field", async () => {
    const { res } = await create({ status: "went", name: "公開したい", visibility: "friends" });
    expect(res.status).toBe(400);
    expect(await friendIds()).toEqual([]);
  });

  it("stores a want with no coordinates and a went_at only for went", async () => {
    const want = (await create({ status: "want", name: "どこか", lat: null, lon: null })).place;
    const went = (await create({ status: "went", name: "ここ" })).place;
    expect(want).toMatchObject({ lat: null, lon: null, status: "want" });
    const rows = await env.DB.prepare("SELECT id, went_at FROM places").all<{ id: string; went_at: string | null }>();
    const wentAt = Object.fromEntries(rows.results.map((r) => [r.id, r.went_at]));
    expect(wentAt[want.id]).toBeNull();
    expect(wentAt[went.id]).toEqual(expect.any(String));
  });

  const long = (n: number) => "あ".repeat(n);
  it.each([
    ["name too long", { name: long(101) }],
    ["empty name", { name: "  " }],
    ["note too long", { note: long(2001) }],
    ["reason too long", { reason: long(2001) }],
    ["tag too long", { tags: { genre: [long(21)], scene: [] } }],
    ["empty tag", { tags: { genre: [" "], scene: [] } }],
    ["11 genre tags", { tags: { genre: Array.from({ length: 11 }, (_, i) => `t${i}`), scene: [] } }],
    ["tags not an array", { tags: { genre: "カフェ" } }],
    ["unknown tag kind", { tags: { mood: ["x"] } }],
    ["lat out of range", { lat: 91, lon: 139 }],
    ["lon out of range", { lat: 35, lon: 181 }],
    ["lat as string", { lat: "35", lon: 139 }],
    ["lat without lon", { lat: 35, lon: null }],
    ["month 13", { visitedMonth: "2026-13" }],
    ["month 00", { visitedMonth: "2026-00" }],
    ["month without year", { visitedMonth: "05" }],
    ["http google url", { googleUrl: "http://maps.google.com/?q=a" }],
    ["lookalike host", { googleUrl: "https://google.com.evil.example/maps" }],
    ["other host", { googleUrl: "https://example.com/maps" }],
    ["javascript url", { googleUrl: "javascript:alert(1)" }],
    ["url with credentials", { googleUrl: "https://user:pass@www.google.com/maps" }],
    ["unknown status", { status: "maybe" }],
    ["unknown field", { photos: [] }],
    ["name not a string", { name: 5 }],
  ])("rejects %s with 400 and a Japanese message", async (_label, override) => {
    const { res, place } = await create({ status: "went", name: "店", ...override });
    expect(res.status).toBe(400);
    expect(place.error).toMatch(/[ぁ-んァ-ン一-龥]/);
    expect((await jsonOf(await call("/api/owner/places"))).places).toEqual([]);
  });

  it("accepts the boundary values", async () => {
    const { res } = await create({
      status: "went",
      name: "あ".repeat(100),
      note: "あ".repeat(2000),
      reason: "あ".repeat(2000),
      tags: { genre: Array.from({ length: 10 }, (_, i) => "あ".repeat(19) + i), scene: ["あ".repeat(20)] },
      visitedMonth: "2026-12",
      lat: -90,
      lon: 180,
    });
    expect(res.status).toBe(201);
    for (const host of ["https://www.google.com/maps/place/x", "https://maps.google.com/?q=a", "https://www.google.co.jp/maps", "https://goo.gl/maps/abc", "https://maps.app.goo.gl/abc"]) {
      expect((await create({ status: "went", name: "u", googleUrl: host })).res.status, host).toBe(201);
    }
  });

  it("rejects a body that is not JSON, or not sent as application/json", async () => {
    expect((await call("/api/owner/places", { method: "POST", body: "{" , headers: { "Content-Type": "application/json" } })).status).toBe(400);
    const plain = await call("/api/owner/places", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ status: "want", name: "x", lat: null, lon: null }),
    });
    expect(plain.status).toBe(400);
    expect((await jsonOf(await call("/api/owner/places"))).places).toEqual([]);
  });

  it("refuses requests from another origin, since there is no login", async () => {
    const res = await send(call, "POST", "/api/owner/places", { status: "want", name: "x", lat: null, lon: null }, { Origin: "https://evil.example" });
    expect(res.status).toBe(403);
    const same = await send(call, "GET", "/api/owner/places", undefined, { Origin: "http://localhost" });
    expect(same.status).toBe(200);
  });
});

describe("公開範囲の移り変わり", () => {
  it("publishes a went place and unpublishes it", async () => {
    const id = (await create({ status: "went", name: "公開する" })).place.id;
    expect((await patch(id, { visibility: "friends" })).status).toBe(200);
    expect(await friendIds()).toEqual([id]);
    await patch(id, { visibility: "private" });
    expect(await friendIds()).toEqual([]);
  });

  it("refuses to publish a want", async () => {
    const id = (await create({ status: "want", name: "行きたい" })).place.id;
    const res = await patch(id, { visibility: "friends" });
    expect(res.status).toBe(400);
    expect((await getPlace(id)).visibility).toBe("private");
    expect(await friendIds()).toEqual([]);
  });

  it("moves want to went as private, stamps went_at, and keeps reason out of note", async () => {
    const id = (await create({ status: "want", name: "気になる店", reason: "友達の言葉: 絶対行って" })).place.id;
    const res = await patch(id, { status: "went", note: "" });
    const place = await jsonOf(res);
    expect(place).toMatchObject({ status: "went", visibility: "private", note: "", reason: "友達の言葉: 絶対行って" });
    expect((await env.DB.prepare("SELECT went_at FROM places WHERE id = ?").bind(id).first<{ went_at: string }>())!.went_at).toEqual(expect.any(String));

    // 公開しても、友達には reason が見えない
    await patch(id, { visibility: "friends" });
    const text = await (await call("/api/book")).text();
    expect(text).toContain("気になる店");
    expect(text).not.toContain("絶対行って");
  });

  it("does not copy reason into note when none is given", async () => {
    const id = (await create({ status: "want", name: "店", reason: "理由" })).place.id;
    const place = await jsonOf(await patch(id, { status: "went" }));
    expect(place.note).toBe("");
    expect(place.reason).toBe("理由");
  });

  it("rejects want to went together with friends, and leaves the place unchanged", async () => {
    const id = (await create({ status: "want", name: "店" })).place.id;
    const res = await patch(id, { status: "went", visibility: "friends", note: "変えない" });
    expect(res.status).toBe(400);
    expect(await getPlace(id)).toMatchObject({ status: "want", visibility: "private", note: "" });
  });

  it("accepts want to went together with private", async () => {
    const id = (await create({ status: "want", name: "店" })).place.id;
    expect((await patch(id, { status: "went", visibility: "private" })).status).toBe(200);
  });

  it("forces private when went goes back to want, and rejects friends in the same request", async () => {
    const id = (await create({ status: "went", name: "店" })).place.id;
    await patch(id, { visibility: "friends" });
    expect((await patch(id, { status: "want", visibility: "friends" })).status).toBe(400);
    expect(await getPlace(id)).toMatchObject({ status: "went", visibility: "friends" });

    const res = await patch(id, { status: "want" });
    expect(await jsonOf(res)).toMatchObject({ status: "want", visibility: "private" });
    expect(await friendIds()).toEqual([]);
    expect((await env.DB.prepare("SELECT went_at FROM places WHERE id = ?").bind(id).first<{ went_at: string | null }>())!.went_at).toBeNull();
  });

  it("orders the book by went_at, newest first, whatever the creation order", async () => {
    const a = (await create({ status: "went", name: "A" })).place.id;
    const b = (await create({ status: "went", name: "B" })).place.id;
    await env.DB.prepare("UPDATE places SET went_at = '2026-03-01T00:00:00.000Z' WHERE id = ?").bind(a).run();
    await env.DB.prepare("UPDATE places SET went_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(b).run();
    await patch(a, { visibility: "friends" });
    await patch(b, { visibility: "friends" });
    expect(await friendIds()).toEqual([a, b]);
  });
});

describe("場所の修正", () => {
  it("changes only the fields that were sent and replaces only the tag kinds that were sent", async () => {
    const id = (await create({ status: "went", name: "元", note: "メモ", tags: { genre: ["カフェ"], scene: ["デート"] } })).place.id;
    const place = await jsonOf(await patch(id, { name: "新", tags: { scene: ["ひとりで"] } }));
    expect(place).toMatchObject({ name: "新", note: "メモ", tags: { genre: ["カフェ"], scene: ["ひとりで"] } });
    const cleared = await jsonOf(await patch(id, { tags: { genre: [] }, area: null }));
    expect(cleared.tags).toEqual({ genre: [], scene: ["ひとりで"] });
  });

  it("does not half-save: an invalid tag leaves the name and the tags as they were", async () => {
    const id = (await create({ status: "went", name: "元", tags: { genre: ["カフェ"], scene: [] } })).place.id;
    expect((await patch(id, { name: "新", tags: { genre: ["あ".repeat(21)] } })).status).toBe(400);
    expect(await getPlace(id)).toMatchObject({ name: "元", tags: { genre: ["カフェ"], scene: [] } });
  });

  it("applies the place update and the tag rewrite in one batch (a failing tag insert rolls the update back)", async () => {
    const id = (await create({ status: "went", name: "元", tags: { genre: ["カフェ"], scene: [] } })).place.id;
    // place_tags の主キー (place_id, kind, name) に合わせて、同じ名前が2つ入ると途中で失敗する形にする
    const { updatePlace } = await import("../src/worker/places");
    await expect(
      updatePlace(env.DB, "owner", id, { name: "途中まで", tags: { genre: ["同じ", "同じ"] } }, new Date().toISOString()),
    ).rejects.toThrow();
    expect(await getPlace(id)).toMatchObject({ name: "元", tags: { genre: ["カフェ"], scene: [] } });
  });

  it("rejects empty patches, half coordinates, unknown fields and unknown ids", async () => {
    const id = (await create({ status: "went", name: "店" })).place.id;
    for (const body of [{}, { lat: 35 }, { lon: 139 }, { lat: null, lon: 139 }, { createdAt: "x" }, { id: "other" }, { sourceName: 5 }]) {
      expect((await patch(id, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await patch("nope", { name: "x" })).status).toBe(404);
    expect((await patch(id, { lat: null, lon: null })).status).toBe(200);
  });

  it("treats blank optional text as null", async () => {
    const id = (await create({ status: "went", name: "店", area: "神保町" })).place.id;
    expect(await jsonOf(await patch(id, { area: "  ", address: "" }))).toMatchObject({ area: null, address: null });
  });
});

describe("写真", () => {
  const upload = (id: string, body: BodyInit = makeJpeg(), headers?: Record<string, string>) =>
    call(`/api/owner/places/${id}/photos`, jpegRequest(body, headers));
  const newPlace = async () => (await create({ status: "went", name: "写真の店" })).place.id as string;

  it("accepts a clean JPEG and stores it in R2 and D1", async () => {
    const id = await newPlace();
    const res = await upload(id);
    expect(res.status).toBe(201);
    const { id: photoId } = await jsonOf(res);
    expect((await getPlace(id)).photoIds).toEqual([photoId]);

    const back = await call(`/api/owner/photos/${photoId}`);
    expect(back.status).toBe(200);
    expect(back.headers.get("Content-Type")).toBe("image/jpeg");
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(makeJpeg());
  });

  it("accepts a JPEG whose EXIF has no GPS (orientation only)", async () => {
    expect((await upload(await newPlace(), makeJpeg({ exif: "orientation-only" }))).status).toBe(201);
  });

  it.each([
    ["EXIF GPS IFD", makeJpeg({ exif: "gps" })],
    ["XMP GPS", makeJpeg({ xmp: "<x exif:GPSLatitude='35,40.0N'/>" })],
  ])("refuses a JPEG with %s and stores nothing", async (_label, bytes) => {
    const id = await newPlace();
    const res = await upload(id, bytes);
    expect(res.status).toBe(400);
    expect((await jsonOf(res)).error).toContain("位置");
    expect((await getPlace(id)).photoIds).toEqual([]);
    expect((await env.PHOTOS.list()).objects).toEqual([]);
  });

  it("checks the real bytes, not the declared type", async () => {
    const id = await newPlace();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
    expect((await upload(id, png)).status).toBe(400);
    expect((await upload(id, makeJpeg(), { "Content-Type": "image/png" })).status).toBe(400);
    expect((await upload(id, makeJpeg().subarray(0, 9))).status).toBe(400); // 途中で切れた JPEG
    expect((await upload(id, new Uint8Array(0))).status).toBe(400);
    expect((await getPlace(id)).photoIds).toEqual([]);
  });

  it("stops reading at 5 MB even when Content-Length is missing or lies", async () => {
    const id = await newPlace();
    const chunk = new Uint8Array(1024 * 1024);
    chunk.set([0xff, 0xd8, 0xff]);
    let sent = 0;
    const stream = (count: number) =>
      new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent++ < count) controller.enqueue(chunk);
          else controller.close();
        },
      });
    const tooBig = await call(`/api/owner/places/${id}/photos`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg", "Content-Length": "100" },
      body: stream(6),
      // @ts-expect-error Workers では不要だが、ストリームの本文には Node 系の型が要求する
      duplex: "half",
    });
    expect(tooBig.status).toBe(413);
    expect(sent).toBeLessThan(8);
    expect((await env.PHOTOS.list()).objects).toEqual([]);
  });

  it("allows 10 photos per place and refuses the 11th, even when sent in parallel", async () => {
    const id = await newPlace();
    const results = await Promise.all(Array.from({ length: 14 }, () => upload(id)));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(10);
    expect(statuses.filter((s) => s === 400)).toHaveLength(4);
    expect((await getPlace(id)).photoIds).toHaveLength(10);
    expect((await env.PHOTOS.list()).objects).toHaveLength(10);
    expect((await upload(id)).status).toBe(400);
  });

  it("numbers new photos after the existing ones", async () => {
    const id = await newPlace();
    const first = (await jsonOf(await upload(id))).id;
    const second = (await jsonOf(await upload(id))).id;
    await call(`/api/owner/photos/${first}`, { method: "DELETE" });
    const third = (await jsonOf(await upload(id))).id;
    expect((await getPlace(id)).photoIds).toEqual([second, third]);
  });

  it("answers 404 for a place that does not exist", async () => {
    expect((await upload("nope")).status).toBe(404);
  });

  it("leaves no photo row when the R2 write fails", async () => {
    const id = await newPlace();
    const broken = new Proxy(env.PHOTOS, {
      get: (target, key) => (key === "put" ? async () => { throw new Error("R2 down"); } : Reflect.get(target, key).bind(target)),
    });
    const res = await call(`/api/owner/places/${id}/photos`, jpegRequest(makeJpeg()), { PHOTOS: broken });
    expect(res.status).toBe(500);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM photos").first<{ n: number }>())!.n).toBe(0);
  });

  it("deletes the R2 object together with the photo row", async () => {
    const id = await newPlace();
    const photoId = (await jsonOf(await upload(id))).id;
    expect((await env.PHOTOS.list()).objects).toHaveLength(1);
    expect((await call(`/api/owner/photos/${photoId}`, { method: "DELETE" })).status).toBe(200);
    expect((await env.PHOTOS.list()).objects).toHaveLength(0);
    expect((await call(`/api/owner/photos/${photoId}`)).status).toBe(404);
    expect((await call(`/api/owner/photos/${photoId}`, { method: "DELETE" })).status).toBe(404);
  });

  it("deletes a place with its tags, photo rows and R2 objects", async () => {
    const id = (await create({ status: "went", name: "消す店", tags: { genre: ["カフェ"], scene: [] } })).place.id;
    await upload(id);
    await upload(id);
    const other = await newPlace();
    await upload(other);

    expect((await call(`/api/owner/places/${id}`, { method: "DELETE" })).status).toBe(200);

    expect(await getPlace(id)).toBeUndefined();
    for (const table of ["photos", "place_tags"]) {
      const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE place_id = ?`).bind(id).first<{ n: number }>();
      expect(row!.n, table).toBe(0);
    }
    expect((await env.PHOTOS.list()).objects).toHaveLength(1);
    expect((await call(`/api/owner/places/${id}`, { method: "DELETE" })).status).toBe(404);
  });

  it("when R2 deletion fails, the DB row is already gone: an orphan object, never a row pointing at nothing", async () => {
    const id = await newPlace();
    const photoId = (await jsonOf(await upload(id))).id;
    const broken = new Proxy(env.PHOTOS, {
      get: (target, key) => (key === "delete" ? async () => { throw new Error("R2 down"); } : Reflect.get(target, key).bind(target)),
    });

    expect((await call(`/api/owner/photos/${photoId}`, { method: "DELETE" }, { PHOTOS: broken })).status).toBe(200);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM photos").first<{ n: number }>())!.n).toBe(0);
    expect((await env.PHOTOS.list()).objects).toHaveLength(1);

    const id2 = await newPlace();
    await upload(id2);
    expect((await call(`/api/owner/places/${id2}`, { method: "DELETE" }, { PHOTOS: broken })).status).toBe(200);
    expect(await getPlace(id2)).toBeUndefined();
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM photos").first<{ n: number }>())!.n).toBe(0);
  });
});
