import { badRequest } from "./http";

const GPS_INFO_TAG = 0x8825;
const NO_LOCATION = "写真に撮影位置の情報が残っています。端末側で JPEG に描き直してから送ってください";
const UNREADABLE = "JPEG として読み取れない画像です";

/**
 * 本物の JPEG で、撮影位置（EXIF の GPS）が残っていないことを確かめる。
 * 端末側で描き直して消している前提だが、サーバーでも受け付けない。判断できない壊れ方も断る
 */
export function assertCleanJpeg(bytes: Uint8Array): void {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw badRequest("JPEG の画像ではありません");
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
    if (marker === 0xda || marker === 0xd9) return;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2; // 長さを持たないマーカー
      continue;
    }
    const length = view.getUint16(offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) break;
    if (marker === 0xe1) assertNoLocation(bytes.subarray(offset + 4, offset + 2 + length));
    offset += 2 + length;
  }
  throw badRequest(UNREADABLE);
}

const latin1 = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);

function assertNoLocation(segment: Uint8Array): void {
  if (latin1(segment.subarray(0, 6)) === "Exif\0\0") return assertNoGpsIfd(segment.subarray(6));
  // XMP に位置が書かれている場合
  if (latin1(segment.subarray(0, 28)) === "http://ns.adobe.com/xap/1.0/" && /GPS(Latitude|Longitude)/.test(latin1(segment))) {
    throw badRequest(NO_LOCATION);
  }
}

function assertNoGpsIfd(tiff: Uint8Array): void {
  if (tiff.length < 8) throw badRequest(UNREADABLE);
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const order = view.getUint16(0);
  if (order !== 0x4949 && order !== 0x4d4d) throw badRequest(UNREADABLE);
  const little = order === 0x4949;

  const ifd = view.getUint32(4, little);
  if (ifd + 2 > tiff.length) throw badRequest(UNREADABLE);
  const count = view.getUint16(ifd, little);
  if (ifd + 2 + count * 12 > tiff.length) throw badRequest(UNREADABLE);
  for (let i = 0; i < count; i++) {
    if (view.getUint16(ifd + 2 + i * 12, little) === GPS_INFO_TAG) throw badRequest(NO_LOCATION);
  }
}
