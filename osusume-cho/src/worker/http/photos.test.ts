import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { insertPhoto, insertPlace, jpegRequest, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";
import { makeJpeg } from "../testing/jpeg";

resetStorage();
const call = makeCall();
const other = makeCall(undefined, "other");
const anyone = makeCall(undefined, null);

const FULL = makeJpeg();
// 小さな版と見分けがつくように、中身を変えた JPEG（メタデータの構造は本物）
const small = (n: number) => {
  const bytes = makeJpeg();
  bytes[bytes.length - 3] = n;
  return bytes;
};
const putSmall = (c: typeof call, id: string, body: BodyInit = small(1), headers: Record<string, string> = { "Content-Type": "image/jpeg" }) =>
  c(`/api/owner/photos/${id}/small`, { method: "PUT", headers, body });
const bytesOf = async (res: Response) => new Uint8Array(await res.arrayBuffer());
const keys = async () => (await env.PHOTOS.list()).objects.map((o) => o.key).sort();

/** 写真を API で1枚追加して id を返す */
async function newPhoto(): Promise<{ placeId: string; photoId: string }> {
  const placeId = (await jsonOf(await send(call, "POST", "/api/owner/places", { status: "went", name: "写真の店", lat: 35.68, lon: 139.76 }))).id as string;
  const res = await call(`/api/owner/places/${placeId}/photos`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: FULL });
  return { placeId, photoId: (await jsonOf(res)).id as string };
}

describe("小さな写真：送る", () => {
  it("stores a small JPEG next to the photo and serves it for size=small", async () => {
    const { photoId } = await newPhoto();
    expect((await putSmall(call, photoId, small(1))).status).toBe(200);

    expect(await bytesOf(await call(`/api/owner/photos/${photoId}?size=small`))).toEqual(small(1));
    expect(await bytesOf(await call(`/api/owner/photos/${photoId}`))).toEqual(FULL);
    expect(await keys()).toHaveLength(2);
    const row = await env.DB.prepare("SELECT small_r2_key FROM photos WHERE id = ?").bind(photoId).first<{ small_r2_key: string }>();
    expect(row?.small_r2_key).toBeTruthy();
  });

  it("replaces the small version when sent again, leaving no orphan", async () => {
    const { photoId } = await newPhoto();
    await putSmall(call, photoId, small(1));
    const before = await keys();
    expect((await putSmall(call, photoId, small(2))).status).toBe(200);

    expect(await bytesOf(await call(`/api/owner/photos/${photoId}?size=small`))).toEqual(small(2));
    expect(await keys()).toEqual(before);
  });

  it("refuses more than 300 KB (413) even without a true Content-Length, and keeps the old small version", async () => {
    const { photoId } = await newPhoto();
    await putSmall(call, photoId, small(1));
    const big = new Uint8Array(301 * 1024);
    big.set([0xff, 0xd8, 0xff]);
    expect((await putSmall(call, photoId, big)).status).toBe(413);
    expect(await bytesOf(await call(`/api/owner/photos/${photoId}?size=small`))).toEqual(small(1));
    // 300KB ちょうどは通る（JPEG として読めるものに限る）
    const limit = new Uint8Array(300 * 1024);
    limit.set(makeJpeg());
    limit.fill(0, makeJpeg().length);
    expect((await putSmall(call, photoId, limit)).status).not.toBe(413);
  });

  it.each([
    ["EXIF GPS IFD", makeJpeg({ exif: "gps" })],
    ["XMP GPS", makeJpeg({ xmp: "<x exif:GPSLatitude='35,40.0N'/>" })],
  ])("refuses a small JPEG with %s and changes nothing", async (_label, bytes) => {
    const { photoId } = await newPhoto();
    const before = await keys();
    const res = await putSmall(call, photoId, bytes);
    expect(res.status).toBe(400);
    expect((await jsonOf(res)).error).toContain("位置");
    expect(await keys()).toEqual(before);
    expect(await bytesOf(await call(`/api/owner/photos/${photoId}?size=small`))).toEqual(FULL);
  });

  it("checks the real bytes and the declared type", async () => {
    const { photoId } = await newPhoto();
    expect((await putSmall(call, photoId, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).status).toBe(400);
    expect((await putSmall(call, photoId, small(1), { "Content-Type": "image/png" })).status).toBe(400);
    expect((await putSmall(call, photoId, new Uint8Array(0))).status).toBe(400);
    expect(await keys()).toHaveLength(1);
  });

  it("answers 404 to other users and for unknown photos, and writes nothing", async () => {
    const { photoId } = await newPhoto();
    expect((await putSmall(other, photoId)).status).toBe(404);
    expect((await putSmall(call, "nope")).status).toBe(404);
    expect((await putSmall(anyone, photoId)).status).toBe(401);
    expect(await keys()).toHaveLength(1);
    // 持ち主の小さな版も、ほかの人には見えない
    await putSmall(call, photoId);
    expect((await other(`/api/owner/photos/${photoId}?size=small`)).status).toBe(404);
  });
});

describe("写真：ほかの人", () => {
  it("answers another user exactly like an unknown id, and deletes nothing", async () => {
    const { photoId } = await newPhoto();
    for (const method of ["GET", "DELETE"]) {
      const theirs = await other(`/api/owner/photos/${photoId}`, { method });
      const unknown = await other("/api/owner/photos/nope", { method });
      expect([theirs.status, await theirs.text()], method).toEqual([404, await unknown.text()]);
    }
    expect(await keys()).toHaveLength(1);
    expect((await call(`/api/owner/photos/${photoId}`)).status).toBe(200);
  });
});

describe("小さな写真：見せる", () => {
  const newLink = async () => jsonOf<{ id: string; token: string }>(await send(call, "POST", "/api/owner/friends", { name: "A" }));
  const link = async () => (await newLink()).token;

  /** 小さな版を持つ写真を API を通さず入れる */
  async function withSmall(id: string, placeId: string) {
    await insertPhoto(id, placeId, 0, [1, 1, 1]);
    await env.PHOTOS.put(`test/${id}-s`, new Uint8Array([2, 2]));
    await env.DB.prepare("UPDATE photos SET small_r2_key = ? WHERE id = ?").bind(`test/${id}-s`, id).run();
  }

  it("serves the small version through the friend link and the preview, with the same headers", async () => {
    await insertPlace({ id: "open" });
    await withSmall("ph", "open");
    const token = await link();
    for (const base of ["/api/photos", `/api/b/${token}/photos`]) {
      const res = await call(`${base}/ph?size=small`);
      expect(res.status).toBe(200);
      expect(await bytesOf(res)).toEqual(new Uint8Array([2, 2]));
      expect(res.headers.get("Content-Type")).toBe("image/jpeg");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(await bytesOf(await call(`${base}/ph`))).toEqual(new Uint8Array([1, 1, 1]));
    }
    expect((await call(`/api/b/${token}/photos/ph?size=small`)).headers.get("Cache-Control")).toBe("private, max-age=3600");
  });

  it("answers 404 for hidden photos in both sizes, exactly like an unknown id", async () => {
    await insertPlace({ id: "private", visibility: "private" });
    await insertPlace({ id: "want", status: "want" });
    await insertPlace({ id: "theirs", userId: "other" });
    await withSmall("ph-private", "private");
    await withSmall("ph-want", "want");
    await withSmall("ph-theirs", "theirs");
    const { id: linkId, token } = await newLink();
    const unknown = await call(`/api/b/${token}/photos/nope?size=small`);
    for (const id of ["ph-private", "ph-want", "ph-theirs"]) {
      for (const path of [`/api/photos/${id}`, `/api/b/${token}/photos/${id}`]) {
        for (const size of ["", "?size=small"]) {
          const res = await call(path + size);
          expect(res.status, path + size).toBe(404);
          expect(await res.text()).toBe(await unknown.clone().text());
        }
      }
    }
    // 止めたリンクも同じ
    await insertPlace({ id: "open" });
    await withSmall("ph-open", "open");
    await send(call, "PATCH", `/api/owner/friends/${linkId}`, { action: "revoke" });
    expect((await call(`/api/b/${token}/photos/ph-open?size=small`)).status).toBe(404);
  });

  it("falls back to the full photo when there is no small one, or its object is missing", async () => {
    await insertPlace({ id: "open" });
    await insertPhoto("plain", "open", 0, [1, 1, 1]);
    await withSmall("lost", "open");
    await env.PHOTOS.delete("test/lost-s");
    const token = await link();
    for (const base of ["/api/photos", `/api/b/${token}/photos`, "/api/owner/photos"]) {
      expect(await bytesOf(await call(`${base}/plain?size=small`))).toEqual(new Uint8Array([1, 1, 1]));
      expect(await bytesOf(await call(`${base}/lost?size=small`))).toEqual(new Uint8Array([1, 1, 1]));
    }
  });

  it("ignores unknown size values", async () => {
    await insertPlace({ id: "open" });
    await withSmall("ph", "open");
    expect(await bytesOf(await call("/api/photos/ph?size=huge"))).toEqual(new Uint8Array([1, 1, 1]));
  });
});

describe("小さな写真：消す", () => {
  it("deletes both objects when one photo is deleted", async () => {
    const { photoId } = await newPhoto();
    await putSmall(call, photoId);
    expect(await keys()).toHaveLength(2);
    expect((await call(`/api/owner/photos/${photoId}`, { method: "DELETE" })).status).toBe(200);
    expect(await keys()).toEqual([]);
  });

  it.each(["photo", "place", "account"])("leaves no small object after deleting the %s, even if saving its key had failed", async (what) => {
    const { placeId, photoId } = await newPhoto();
    const DB = new Proxy(env.DB, {
      get: (db, key) => (key === "prepare" ? (sql: string) => { if (sql.startsWith("UPDATE photos SET small")) throw new Error("D1 down"); return db.prepare(sql); } : Reflect.get(db, key).bind(db)),
    });
    expect((await call(`/api/owner/photos/${photoId}/small`, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: small(1) }, { vars: { DB } })).status).toBe(500);
    expect(await keys()).toHaveLength(2);

    const path = { photo: `/api/owner/photos/${photoId}`, place: `/api/owner/places/${placeId}`, account: "/api/owner/me" }[what]!;
    expect((await send(call, "DELETE", path)).status).toBe(200);
    expect(await keys()).toEqual([]);
  });

  it("deletes both objects when the place is deleted", async () => {
    const a = await newPhoto();
    await putSmall(call, a.photoId);
    const b = await newPhoto();
    await putSmall(call, b.photoId);
    expect(await keys()).toHaveLength(4);
    expect((await call(`/api/owner/places/${a.placeId}`, { method: "DELETE" })).status).toBe(200);
    expect(await keys()).toHaveLength(2);
    expect((await call(`/api/owner/photos/${b.photoId}?size=small`)).status).toBe(200);
  });

  it("deletes both objects when the account is deleted, and keeps other people's", async () => {
    const mine = await newPhoto();
    await putSmall(call, mine.photoId);
    await insertPlace({ id: "theirs", userId: "other" });
    await insertPhoto("ph-theirs", "theirs", 0);
    await env.PHOTOS.put("test/ph-theirs-s", new Uint8Array([2]));
    await env.DB.prepare("UPDATE photos SET small_r2_key = 'test/ph-theirs-s' WHERE id = 'ph-theirs'").run();
    expect(await keys()).toHaveLength(4);
    expect((await send(call, "DELETE", "/api/owner/me")).status).toBe(200);
    expect(await keys()).toEqual(["test/ph-theirs", "test/ph-theirs-s"]);
  });
});

describe("写真", () => {
  const upload = (id: string, body: BodyInit = makeJpeg(), headers?: Record<string, string>) =>
    call(`/api/owner/places/${id}/photos`, jpegRequest(body, headers));
  const newPlace = async () => (await jsonOf(await send(call, "POST", "/api/owner/places", { status: "went", name: "写真の店", lat: 35.68, lon: 139.76 }))).id as string;
  const getPlace = async (id: string) => (await jsonOf(await call("/api/owner/places"))).places.find((p: { id: string }) => p.id === id);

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
