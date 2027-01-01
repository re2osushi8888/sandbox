import type { PhotoId, PlaceId, UserId } from "../domain/ids";
import type { CleanJpeg, PhotoKey, StoredPhoto } from "../domain/photo";

/** 写真の行 */
export interface PhotosPort {
  /** その場所の枚数。場所が無ければ null */
  readonly countIn: (owner: UserId, placeId: PlaceId) => Promise<number | null>;
  /** 最後に並べる。数えるのと足すのは1文なので、同時に来ても上限を超えない */
  readonly add: (owner: UserId, placeId: PlaceId, photo: { readonly id: PhotoId; readonly key: PhotoKey }) => Promise<"added" | "full">;
  readonly find: (owner: UserId, id: PhotoId) => Promise<StoredPhoto | null>;
  /** missing は、置いている間に写真が消えたとき */
  readonly setSmall: (owner: UserId, id: PhotoId, key: PhotoKey) => Promise<"saved" | "missing">;
  /** 消した写真を返す（中身は呼んだ側が消す） */
  readonly remove: (owner: UserId, id: PhotoId) => Promise<StoredPhoto | null>;
}

/** 写真の中身（R2）。必ず、行を消してからこちらを消す */
export interface PhotoStoragePort {
  /** 同じキーなら上書き */
  readonly put: (key: PhotoKey, jpeg: CleanJpeg) => Promise<void>;
  readonly open: (key: PhotoKey) => Promise<ReadableStream | null>;
  /** 失敗しても止めない。残るのは、どの行も指していない中身だけ */
  readonly remove: (keys: readonly PhotoKey[]) => Promise<void>;
}
