import type { JpegError, PhotoLimitError, TooManyPhotos } from "./errors";
import type { Brand, PhotoId, PlaceId } from "./ids";
import { err, ok, type Result } from "./result";

/** 本物の JPEG で、撮影位置が残っていないと確かめた中身。R2 に置けるのは、この型だけ */
export type CleanJpeg = Brand<Uint8Array, "CleanJpeg">;

/** R2 のキー */
export type PhotoKey = Brand<string, "PhotoKey">;

export interface StoredPhoto {
  readonly key: PhotoKey;
  /** 一覧用の小さな版。無い写真もある */
  readonly smallKey: PhotoKey | null;
  readonly contentType: string;
}

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_SMALL_BYTES = 300 * 1024;
export const MAX_PHOTOS_PER_PLACE = 10;


// お金をかけないための上限（docs/policy.md）。R2 は 10GB を超えると課金され、支払いの上限は設定できない
export const MAX_PHOTOS_PER_USER = 500;
/** 全員の分の合計。元の写真と小さな版の両方 */
export const MAX_STORED_BYTES = 9_000_000_000;
/** 残りがこの枚数以下になったら、画面で知らせる */
export const PHOTOS_LEFT_WARNING = 50;
/** 大きさをまだ調べていない写真は、これだけあるとして数える */
export const UNSIZED_BYTES = MAX_PHOTO_BYTES + MAX_SMALL_BYTES;

export interface PhotoLimits {
  readonly perUser: number;
  readonly storedBytes: number;
}
export const PHOTO_LIMITS: PhotoLimits = { perUser: MAX_PHOTOS_PER_USER, storedBytes: MAX_STORED_BYTES };

/** mine はその人の枚数、stored は全員の分の合計バイト */
export interface PhotoUsage {
  readonly mine: number;
  readonly stored: number;
}

/** もう1枚足せるか。inPlace はその場所の枚数 */
export function roomFor(inPlace: number, { mine, stored }: PhotoUsage, limits: PhotoLimits): Result<null, TooManyPhotos | PhotoLimitError> {
  if (inPlace >= MAX_PHOTOS_PER_PLACE) return err({ kind: "too_many_photos" });
  if (mine >= limits.perUser) return err({ kind: "photo_limit", max: limits.perUser });
  return stored < limits.storedBytes ? ok(null) : err({ kind: "storage_full" });
}

/** 画面に出す残り。left は、その人があと何枚足せるか */
export const usageView = ({ mine, stored }: PhotoUsage, limits: PhotoLimits) => ({
  left: Math.max(0, limits.perUser - mine),
  warn: limits.perUser - mine <= PHOTOS_LEFT_WARNING,
  storageFull: stored >= limits.storedBytes,
});

export const keyOf = (placeId: PlaceId, id: PhotoId) => `photos/${placeId}/${id}.jpg` as PhotoKey;
/** 小さな版のキーは元のキーから決める。送り直しは同じキーへの上書きになり、使われないオブジェクトが残らない */
export const smallKeyOf = (key: PhotoKey) => key.replace(/(\.jpg)?$/, "-s.jpg") as PhotoKey;
/**
 * 消すときに使う。元の写真と小さな版の両方。小さな版は、行に書く前に失敗すると R2 にだけ残るので、
 * 行に無くても決まったキーを消す（無いキーを消しても何も起きない）
 */
export const keysOf = ({ key, smallKey }: StoredPhoto): PhotoKey[] => [...new Set([key, smallKeyOf(key), ...(smallKey ? [smallKey] : [])])];

// ---- 中身の検査 ----

/**
 * 本物の JPEG で、撮影位置（EXIF の GPS）が残っていないことを確かめる。
 * 端末側で描き直して消している前提だが、サーバーでも受け付けない。判断できない壊れ方も断る
 */
export function cleanJpeg(bytes: Uint8Array): Result<CleanJpeg, JpegError> {
  const problem = problemOf(bytes);
  return problem ? err({ kind: problem }) : ok(bytes as CleanJpeg);
}

type Problem = JpegError["kind"] | null;

function problemOf(bytes: Uint8Array): Problem {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return "not_jpeg";
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xff) {
      offset += 1; // 詰め物の 0xFF
      continue;
    }
    // 画像データ（SOS）か終端（EOI）に着けば、メタデータはもう無い
    if (marker === 0xda || marker === 0xd9) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2; // 長さを持たないマーカー
      continue;
    }
    const length = view.getUint16(offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) break;
    const problem = marker === 0xe1 ? locationIn(bytes.subarray(offset + 4, offset + 2 + length)) : null;
    if (problem) return problem;
    offset += 2 + length;
  }
  return "unreadable_jpeg";
}

const latin1 = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);

/** APP1 の中身 */
function locationIn(segment: Uint8Array): Problem {
  if (latin1(segment.subarray(0, 6)) === "Exif\0\0") return gpsIfdIn(segment.subarray(6));
  // XMP に位置が書かれている場合
  const xmp = latin1(segment.subarray(0, 28)) === "http://ns.adobe.com/xap/1.0/" && /GPS(Latitude|Longitude)/.test(latin1(segment));
  return xmp ? "jpeg_has_location" : null;
}

const GPS_INFO_TAG = 0x8825;

function gpsIfdIn(tiff: Uint8Array): Problem {
  if (tiff.length < 8) return "unreadable_jpeg";
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const order = view.getUint16(0);
  if (order !== 0x4949 && order !== 0x4d4d) return "unreadable_jpeg";
  const little = order === 0x4949;

  const ifd = view.getUint32(4, little);
  if (ifd + 2 > tiff.length) return "unreadable_jpeg";
  const count = view.getUint16(ifd, little);
  if (ifd + 2 + count * 12 > tiff.length) return "unreadable_jpeg";
  for (let i = 0; i < count; i++) {
    if (view.getUint16(ifd + 2 + i * 12, little) === GPS_INFO_TAG) return "jpeg_has_location";
  }
  return null;
}

if (import.meta.vitest) {
  const { expect, it } = import.meta.vitest;

  const ascii = (text: string) => [...text].map((ch) => ch.charCodeAt(0));
  const app1 = (data: number[]) => [0xff, 0xe1, 0, data.length + 2, ...data];
  /** SOI、APP1 を1つ、SOS */
  const jpeg = (...segments: number[]) => new Uint8Array([0xff, 0xd8, ...segments, 0xff, 0xda, 0, 2]);
  /** IFD0 にタグを1つだけ持つ EXIF */
  const exif = (order: "MM" | "II", tag: number) => {
    const u16 = (n: number) => (order === "MM" ? [n >> 8, n & 0xff] : [n & 0xff, n >> 8]);
    const u32 = (n: number) => (order === "MM" ? [0, 0, ...u16(n)] : [...u16(n), 0, 0]);
    return app1([...ascii("Exif\0\0"), ...ascii(order), ...u16(42), ...u32(8), ...u16(1), ...u16(tag), ...u16(3), ...u32(1), ...u32(1), ...u32(0)]);
  };
  const kindOf = (bytes: Uint8Array) => {
    const checked = cleanJpeg(bytes);
    return checked.ok ? null : checked.error.kind;
  };

  it("accepts a JPEG whose metadata has no location", () => {
    expect(kindOf(jpeg())).toBeNull();
    expect(kindOf(jpeg(...exif("MM", 0x0112)))).toBeNull();
    expect(kindOf(jpeg(0xff, ...exif("II", 0x0112)))).toBeNull();
  });

  it("refuses a location in EXIF of either byte order, or in XMP", () => {
    expect(kindOf(jpeg(...exif("MM", 0x8825)))).toBe("jpeg_has_location");
    expect(kindOf(jpeg(...exif("II", 0x8825)))).toBe("jpeg_has_location");
    expect(kindOf(jpeg(...app1(ascii("http://ns.adobe.com/xap/1.0/\0<x exif:GPSLongitude='1'/>"))))).toBe("jpeg_has_location");
  });

  it("refuses other formats, and JPEGs it cannot read to the image data", () => {
    expect(kindOf(new Uint8Array())).toBe("not_jpeg");
    expect(kindOf(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("not_jpeg");
    expect(kindOf(jpeg(...exif("MM", 0x8825)).subarray(0, 12))).toBe("unreadable_jpeg");
    expect(kindOf(jpeg(...app1(ascii("Exif\0\0XX*\0\0\0\0\u0008"))))).toBe("unreadable_jpeg");
    expect(kindOf(jpeg(...app1(ascii("Exif\0\0MM"))))).toBe("unreadable_jpeg");
  });

  it("keeps 10 photos per place, 500 per person and 9 GB in total", () => {
    const room = (inPlace: number, mine: number, stored: number) => {
      const r = roomFor(inPlace, { mine, stored }, PHOTO_LIMITS);
      return r.ok ? null : r.error.kind;
    };
    expect(room(9, 499, 8_999_999_999)).toBeNull();
    expect(room(10, 0, 0)).toBe("too_many_photos");
    expect(room(0, 500, 0)).toBe("photo_limit");
    expect(room(0, 0, 9_000_000_000)).toBe("storage_full");
  });

  it("warns when 50 or fewer photos are left", () => {
    expect(usageView({ mine: 449, stored: 0 }, PHOTO_LIMITS)).toEqual({ left: 51, warn: false, storageFull: false });
    expect(usageView({ mine: 450, stored: 0 }, PHOTO_LIMITS)).toEqual({ left: 50, warn: true, storageFull: false });
    expect(usageView({ mine: 501, stored: 9_000_000_000 }, PHOTO_LIMITS)).toEqual({ left: 0, warn: true, storageFull: true });
  });

  it("names the small version after the photo", () => {
    expect(smallKeyOf("photos/p/a.jpg" as PhotoKey)).toBe("photos/p/a-s.jpg");
    expect(smallKeyOf("test/a" as PhotoKey)).toBe("test/a-s.jpg");
  });

  it("removes the small version even when the row does not know it", () => {
    const stored = (smallKey: string | null) => ({ key: "a.jpg" as PhotoKey, smallKey: smallKey as PhotoKey | null, contentType: "image/jpeg" });
    expect(keysOf(stored(null))).toEqual(["a.jpg", "a-s.jpg"]);
    expect(keysOf(stored("a-s.jpg"))).toEqual(["a.jpg", "a-s.jpg"]);
    expect(keysOf(stored("old-small"))).toEqual(["a.jpg", "a-s.jpg", "old-small"]);
  });
}
