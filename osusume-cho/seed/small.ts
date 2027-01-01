// 一覧用の小さな写真（長辺 640px、画質 72）を sips で作る。アプリが端末側で作るものと同じ大きさ。
//   node seed/small.ts   seed/photos/ の <名前>.jpg に対して、無い <名前>-s.jpg を作る（コミットするファイルを作り直すときだけ）
// sips は Exif の入れ物（撮影位置は入らない）を付けるので、APP1（Exif / XMP）を外してメタデータの無い JPEG にする
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const SMALL_EDGE = 640;
export const SMALL_QUALITY = 72;

/** JPEG から APP1 以降、画像データの手前までのメタデータ（APP1〜APP15、コメント）を外す。JFIF（APP0）は残す */
export function stripMetadata(bytes: Uint8Array): Buffer {
  const out: Uint8Array[] = [bytes.subarray(0, 2)];
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1]!;
    if (marker === 0xda) break; // 画像データ
    const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!drop) out.push(bytes.subarray(offset, offset + 2 + length));
    offset += 2 + length;
  }
  out.push(bytes.subarray(offset));
  return Buffer.concat(out);
}

const longEdge = (file: string): number =>
  Math.max(...[...execFileSync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", file], { encoding: "utf8" }).matchAll(/pixel(?:Width|Height): (\d+)/g)].map((m) => Number(m[1])));

/** from の JPEG を縮めて to に書く。元より大きくはしない（sips -Z は小さな画像を拡大する） */
export function makeSmall(from: string, to: string): void {
  execFileSync("sips", ["-Z", String(Math.min(SMALL_EDGE, longEdge(from))), "-s", "format", "jpeg", "-s", "formatOptions", String(SMALL_QUALITY), from, "--out", to], { stdio: "ignore" });
  writeFileSync(to, stripMetadata(readFileSync(to)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = path.join(import.meta.dirname, "photos");
  const names = readdirSync(dir).filter((n) => n.endsWith(".jpg") && !n.endsWith("-s.jpg"));
  const existing = new Set(readdirSync(dir));
  for (const name of names) {
    const small = name.replace(/\.jpg$/, "-s.jpg");
    if (!existing.has(small)) makeSmall(path.join(dir, name), path.join(dir, small));
  }
  console.log(`${names.length} 枚の小さな版を確かめました`);
}
