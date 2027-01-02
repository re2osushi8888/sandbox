import type { PhotoId, PlaceId, UserId } from "../domain/ids";
import type { CleanJpeg, PhotoKey, PhotoLimits, PhotoUsage, StoredPhoto } from "../domain/photo";

/** 写真の行 */
export interface PhotosPort {
  /** その場所の枚数。場所が無ければ null */
  readonly countIn: (owner: UserId, placeId: PlaceId) => Promise<number | null>;
  readonly usage: (owner: UserId) => Promise<PhotoUsage>;
  /** 大きさをまだ調べていない写真（全員の分。大きさを埋めるためだけに使う） */
  readonly unsized: (limit: number) => Promise<readonly { readonly id: PhotoId; readonly key: PhotoKey; readonly smallKey: PhotoKey | null }[]>;
  readonly setSizes: (id: PhotoId, bytes: number, smallBytes: number) => Promise<void>;
  /** 最後に並べる。数えるのと足すのは1文なので、同時に来ても上限を超えない */
  readonly add: (owner: UserId, placeId: PlaceId, photo: { readonly id: PhotoId; readonly key: PhotoKey; readonly bytes: number }, limits: PhotoLimits) => Promise<"added" | "full" | "user_full" | "storage_full">;
  readonly find: (owner: UserId, id: PhotoId) => Promise<StoredPhoto | null>;
  /** missing は、置いている間に写真が消えたとき。合計が上限を超えるなら storage_full（いまより大きくしない置き直しは通す） */
  readonly setSmall: (owner: UserId, id: PhotoId, key: PhotoKey, bytes: number, limits: PhotoLimits) => Promise<"saved" | "missing" | "storage_full">;
  /** 消した写真を返す（中身は呼んだ側が消す） */
  readonly remove: (owner: UserId, id: PhotoId) => Promise<StoredPhoto | null>;
}

/** 写真の中身（R2）。必ず、行を消してからこちらを消す */
export interface PhotoStoragePort {
  /** 同じキーなら上書き */
  readonly put: (key: PhotoKey, jpeg: CleanJpeg) => Promise<void>;
  readonly open: (key: PhotoKey) => Promise<ReadableStream | null>;
  /** 中身の大きさ。無ければ null */
  readonly size: (key: PhotoKey) => Promise<number | null>;
  /** 失敗しても止めない。残るのは、どの行も指していない中身だけ */
  readonly remove: (keys: readonly PhotoKey[]) => Promise<void>;
}
