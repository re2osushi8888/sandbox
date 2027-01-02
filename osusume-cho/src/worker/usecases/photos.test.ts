import { describe, expect, it } from "vitest";
import { PhotoId, PlaceId, UserId } from "../domain/ids";
import type { CleanJpeg, PhotoKey, StoredPhoto } from "../domain/photo";
import { err, ok } from "../domain/result";
import type { PhotoStoragePort, PhotosPort } from "../ports/photos";
import { addPhoto, putSmallPhoto, type ReadUpload, removePhoto } from "./photos";

const ME = UserId("me");
const OTHER = UserId("other");
const PLACE = PlaceId("p");
const ID = PhotoId("a");

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]);
const send = (bytes: Uint8Array | null = JPEG): ReadUpload => async () => ok(bytes);

const saved: StoredPhoto = { key: "a.jpg" as PhotoKey, smallKey: null, contentType: "image/jpeg" };

/** ME の場所 p が1つ。count は数えた枚数。他の要求が間に割り込んだことは add / setSmall の答えで表す */
function memory({ count = 0, add = "added", setSmall = "saved", files = [] as string[] }: { count?: number; add?: "added" | "full" | "user_full" | "storage_full"; setSmall?: "saved" | "missing" | "storage_full"; files?: string[] } = {}) {
  const stored = new Map<string, Uint8Array>(files.map((key) => [key, JPEG]));
  const rows: string[] = [];
  const photos: PhotosPort = {
    countIn: async (owner, placeId) => (owner === ME && placeId === PLACE ? count : null),
    usage: async () => ({ mine: count, stored: 0 }),
    unsized: async () => [],
    setSizes: async () => undefined,
    add: async (_owner, _placeId, { key }) => {
      if (add === "added") rows.push(key);
      return add;
    },
    find: async (owner, id) => (owner === ME && id === ID ? saved : null),
    setSmall: async () => setSmall,
    remove: async (owner, id) => (owner === ME && id === ID ? saved : null),
  };
  const photoStorage: Pick<PhotoStoragePort, "put" | "size" | "remove"> = {
    size: async (key) => stored.get(key)?.length ?? null,
    put: async (key, jpeg: CleanJpeg) => void stored.set(key, jpeg),
    remove: async (keys) => keys.forEach((key) => stored.delete(key)),
  };
  return { photos, photoStorage, rows, files: () => [...stored.keys()] };
}

const add = (io: ReturnType<typeof memory>) => addPhoto({ ...io, newId: () => "n" });

describe("addPhoto", () => {
  it("stores the bytes and the row under the same key", async () => {
    const io = memory();
    expect(await add(io)(ME, PLACE, send())).toEqual({ ok: true, value: "n" });
    expect(io.files()).toEqual(["photos/p/n.jpg"]);
    expect(io.rows).toEqual(["photos/p/n.jpg"]);
  });

  it("does not read the body for another person's place or a full one", async () => {
    const read: ReadUpload = async () => {
      throw new Error("読まないはず");
    };
    expect(await add(memory())(OTHER, PLACE, read)).toEqual({ ok: false, error: { kind: "not_found", what: "place" } });
    expect(await add(memory({ count: 10 }))(ME, PLACE, read)).toEqual({ ok: false, error: { kind: "too_many_photos" } });
  });

  it.each<[string, ReadUpload, string]>([
    ["another type", async () => err({ kind: "not_jpeg_type" }), "not_jpeg_type"],
    ["too large a body", send(null), "photo_too_large"],
    ["bytes that are not a JPEG", send(new Uint8Array([1])), "not_jpeg"],
  ])("stores nothing for %s", async (_label, read, kind) => {
    const io = memory();
    expect(await add(io)(ME, PLACE, read)).toEqual({ ok: false, error: { kind } });
    expect([io.files(), io.rows]).toEqual([[], []]);
  });

  it("takes the bytes back when the place filled up in the meantime", async () => {
    const io = memory({ count: 9, add: "full" });
    expect(await add(io)(ME, PLACE, send())).toEqual({ ok: false, error: { kind: "too_many_photos" } });
    expect(io.files()).toEqual([]);
  });
});

describe("putSmallPhoto", () => {
  it("stores the small version next to the photo", async () => {
    const io = memory({ files: ["a.jpg"] });
    expect(await putSmallPhoto(io)(ME, ID, send())).toEqual({ ok: true, value: null });
    expect(io.files()).toEqual(["a.jpg", "a-s.jpg"]);
  });

  it("takes the bytes back when the photo was deleted in the meantime", async () => {
    const io = memory({ setSmall: "missing" });
    expect(await putSmallPhoto(io)(ME, ID, send())).toEqual({ ok: false, error: { kind: "not_found", what: "photo" } });
    expect(io.files()).toEqual([]);
  });

  it("treats another person's photo as missing", async () => {
    const io = memory({ files: ["a.jpg"] });
    expect(await putSmallPhoto(io)(OTHER, ID, send())).toEqual({ ok: false, error: { kind: "not_found", what: "photo" } });
    expect(io.files()).toEqual(["a.jpg"]);
  });
});

describe("removePhoto", () => {
  it("removes the bytes of my photo, and nothing for another person", async () => {
    const io = memory({ files: ["a.jpg"] });
    expect(await removePhoto(io)(OTHER, ID)).toEqual({ ok: false, error: { kind: "not_found", what: "photo" } });
    expect(io.files()).toEqual(["a.jpg"]);
    expect(await removePhoto(io)(ME, ID)).toEqual({ ok: true, value: null });
    expect(io.files()).toEqual([]);
  });
});
