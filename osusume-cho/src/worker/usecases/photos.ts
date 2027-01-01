import type { NotFound, PhotoError } from "../domain/errors";
import { PhotoId, type PlaceId, type UserId } from "../domain/ids";
import { type CleanJpeg, cleanJpeg, keyOf, keysOf, MAX_PHOTO_BYTES, MAX_SMALL_BYTES, roomFor, smallKeyOf } from "../domain/photo";
import { err, ok, type Result } from "../domain/result";
import type { PhotoStoragePort, PhotosPort } from "../ports/photos";
import type { NewId } from "../ports/system";

// 表示は判断が無いので、photos.find をそのまま http に渡す

/** 送られてきた本文。断る相手の分は読まないように、呼ばれてから読む。maxBytes を超えたら null */
export type ReadUpload = (maxBytes: number) => Promise<Result<Uint8Array | null, { readonly kind: "not_jpeg_type" }>>;

const receive = async (read: ReadUpload, maxBytes: number, tooLarge: "photo_too_large" | "small_photo_too_large"): Promise<Result<CleanJpeg, PhotoError>> => {
  const body = await read(maxBytes);
  if (!body.ok) return body;
  return body.value ? cleanJpeg(body.value) : err({ kind: tooLarge });
};

/**
 * R2 に置いてから DB に書く。途中で失敗しても残るのは使われない R2 のオブジェクトだけで、
 * 中身の無い写真の行はできない
 */
export const addPhoto =
  ({ photos, photoStorage, newId }: { photos: Pick<PhotosPort, "countIn" | "add">; photoStorage: Pick<PhotoStoragePort, "put" | "remove">; newId: NewId }) =>
  async (owner: UserId, placeId: PlaceId, read: ReadUpload): Promise<Result<PhotoId, NotFound<"place"> | PhotoError>> => {
    const count = await photos.countIn(owner, placeId);
    if (count === null) return err({ kind: "not_found", what: "place" });
    const room = roomFor(count);
    if (!room.ok) return room;

    const jpeg = await receive(read, MAX_PHOTO_BYTES, "photo_too_large");
    if (!jpeg.ok) return jpeg;

    const id = PhotoId(newId());
    const key = keyOf(placeId, id);
    await photoStorage.put(key, jpeg.value);
    // 数えたあとに、同時に送られた写真で埋まることがある
    if ((await photos.add(owner, placeId, { id, key })) === "full") {
      await photoStorage.remove([key]);
      return err({ kind: "too_many_photos" });
    }
    return ok(id);
  };

/** 小さな版を置く（作り直しもここ）。元の写真と同じ検査を通す */
export const putSmallPhoto =
  ({ photos, photoStorage }: { photos: Pick<PhotosPort, "find" | "setSmall">; photoStorage: Pick<PhotoStoragePort, "put" | "remove"> }) =>
  async (owner: UserId, id: PhotoId, read: ReadUpload): Promise<Result<null, NotFound<"photo"> | PhotoError>> => {
    const photo = await photos.find(owner, id);
    if (!photo) return err({ kind: "not_found", what: "photo" });

    const jpeg = await receive(read, MAX_SMALL_BYTES, "small_photo_too_large");
    if (!jpeg.ok) return jpeg;

    const key = smallKeyOf(photo.key);
    await photoStorage.put(key, jpeg.value);
    // 置いている間に写真が消えていたら、置いた分を片づける
    if ((await photos.setSmall(owner, id, key)) === "missing") {
      await photoStorage.remove([key]);
      return err({ kind: "not_found", what: "photo" });
    }
    return ok(null);
  };

export const removePhoto =
  ({ photos, photoStorage }: { photos: Pick<PhotosPort, "remove">; photoStorage: Pick<PhotoStoragePort, "remove"> }) =>
  async (owner: UserId, id: PhotoId): Promise<Result<null, NotFound<"photo">>> => {
    const removed = await photos.remove(owner, id);
    if (!removed) return err({ kind: "not_found", what: "photo" });
    // 行を先に消す。中身を消せなくても、消えた写真を指す行は残らない
    await photoStorage.remove(keysOf(removed));
    return ok(null);
  };
