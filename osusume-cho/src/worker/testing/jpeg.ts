// テスト用の JPEG の組み立て（中身の画像は無く、メタデータの構造だけ本物）

const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 0xffff)];
const ascii = (s: string) => [...s].map((ch) => ch.charCodeAt(0));
const segment = (marker: number, data: number[]) => [0xff, marker, ...u16(data.length + 2), ...data];

/** EXIF（ビッグエンディアン）。IFD0 にタグを並べ、gps なら GPS の IFD も付ける */
function exif(kind: "gps" | "orientation-only"): number[] {
  const entry = (tag: number, type: number, value: number) => [...u16(tag), ...u16(type), ...u32(1), ...u32(value)];
  const ifd0 = 8;
  if (kind === "orientation-only") {
    return [...ascii("MM"), ...u16(42), ...u32(ifd0), ...u16(1), ...entry(0x0112, 3, 1 << 16), ...u32(0)];
  }
  const gpsIfd = ifd0 + 2 + 12 + 4;
  return [
    ...ascii("MM"), ...u16(42), ...u32(ifd0),
    ...u16(1), ...entry(0x8825, 4, gpsIfd), ...u32(0),
    // GPS IFD: GPSVersionID 1 つ
    ...u16(1), ...u16(0), ...u16(1), ...u32(4), ...u32(0x02030000), ...u32(0),
  ];
}

/** fill は画像データの部分。写真ごとに中身を変えて、取り違えを見つけられるようにする */
export function makeJpeg({ exif: kind, xmp, fill = [1, 2, 3, 4] }: { exif?: "gps" | "orientation-only"; xmp?: string; fill?: number[] } = {}): Uint8Array {
  const bytes = [
    0xff, 0xd8,
    ...segment(0xe0, [...ascii("JFIF\0"), 1, 1, 0, ...u16(1), ...u16(1), 0, 0]),
    ...(kind ? segment(0xe1, [...ascii("Exif\0\0"), ...exif(kind)]) : []),
    ...(xmp ? segment(0xe1, [...ascii("http://ns.adobe.com/xap/1.0/\0"), ...ascii(xmp)]) : []),
    ...segment(0xda, [1, 1, 0, 0, 63, 0]),
    ...fill,
    0xff, 0xd9,
  ];
  return new Uint8Array(bytes);
}
