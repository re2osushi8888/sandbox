import type { NotFound, PhotoError } from "../domain/errors";
import { PhotoId, type PlaceId, type UserId } from "../domain/ids";
import { type CleanJpeg, cleanJpeg, keyOf, keysOf, MAX_PHOTO_BYTES, MAX_SMALL_BYTES, PHOTO_LIMITS, type PhotoLimits, roomFor, smallKeyOf, usageView } from "../domain/photo";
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

// 1回のアップロードで大きさを調べる枚数。R2 を1枚あたり2回読むので、少なく抑える
const SIZE_AT_ONCE = 10;

/** 大きさを持たない古い写真を、少しずつ調べて埋める */
async function measure(photos: Pick<PhotosPort, "unsized" | "setSizes">, photoStorage: Pick<PhotoStoragePort, "size">) {
  for (const { id, key, smallKey } of await photos.unsized(SIZE_AT_ONCE)) {
    const [bytes, smallBytes] = await Promise.all([photoStorage.size(key), smallKey ? photoStorage.size(smallKey) : 0]);
    await photos.setSizes(id, bytes ?? 0, smallBytes ?? 0);
  }
}

/** 画面に出す残り枚数 */
export const photoUsage =
  ({ photos, limits = PHOTO_LIMITS }: { photos: Pick<PhotosPort, "usage">; limits?: PhotoLimits }) =>
  async (owner: UserId) =>
    usageView(await photos.usage(owner), limits);

/**
 * R2 に置いてから DB に書く。途中で失敗しても残るのは使われない R2 のオブジェクトだけで、
 * 中身の無い写真の行はできない
 */
export const addPhoto =
  ({
    photos,
    photoStorage,
    newId,
    limits = PHOTO_LIMITS,
  }: {
    photos: Pick<PhotosPort, "countIn" | "usage" | "unsized" | "setSizes" | "add">;
    photoStorage: Pick<PhotoStoragePort, "put" | "size" | "remove">;
    newId: NewId;
    limits?: PhotoLimits;
  }) =>
  async (owner: UserId, placeId: PlaceId, read: ReadUpload): Promise<Result<PhotoId, NotFound<"place"> | PhotoError>> => {
    const count = await photos.countIn(owner, placeId);
    if (count === null) return err({ kind: "not_found", what: "place" });
    await measure(photos, photoStorage);
    const room = roomFor(count, await photos.usage(owner), limits);
    if (!room.ok) return room;

    const jpeg = await receive(read, MAX_PHOTO_BYTES, "photo_too_large");
    if (!jpeg.ok) return jpeg;

    const id = PhotoId(newId());
    const key = keyOf(placeId, id);
    await photoStorage.put(key, jpeg.value);
    // 数えたあとに、同時に送られた写真で埋まることがある
    const added = await photos.add(owner, placeId, { id, key, bytes: jpeg.value.byteLength }, limits);
    if (added === "added") return ok(id);
    await photoStorage.remove([key]);
    if (added === "user_full") return err({ kind: "photo_limit", max: limits.perUser });
    return err({ kind: added === "full" ? "too_many_photos" : "storage_full" });
  };

/** 小さな版を置く（作り直しもここ）。元の写真と同じ検査を通す */
export const putSmallPhoto =
  ({ photos, photoStorage, limits = PHOTO_LIMITS }: { photos: Pick<PhotosPort, "find" | "setSmall">; photoStorage: Pick<PhotoStoragePort, "put" | "remove">; limits?: PhotoLimits }) =>
  async (owner: UserId, id: PhotoId, read: ReadUpload): Promise<Result<null, NotFound<"photo"> | PhotoError>> => {
    const photo = await photos.find(owner, id);
    if (!photo) return err({ kind: "not_found", what: "photo" });

    const jpeg = await receive(read, MAX_SMALL_BYTES, "small_photo_too_large");
    if (!jpeg.ok) return jpeg;

    const key = smallKeyOf(photo.key);
    await photoStorage.put(key, jpeg.value);
    const saved = await photos.setSmall(owner, id, key, jpeg.value.byteLength, limits);
    if (saved === "saved") return ok(null);
    // 置いている間に写真が消えていたら、置いた分を片づける。容量で断るときも同じ
    // （前の小さな版があった場合は、行が指しているので残す）
    if (saved === "missing" || !photo.smallKey) await photoStorage.remove([key]);
    return saved === "missing" ? err({ kind: "not_found", what: "photo" }) : err({ kind: "storage_full" });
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
