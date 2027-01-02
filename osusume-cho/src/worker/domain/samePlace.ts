import { metersBetween, regionOf } from "../../shared/region";
import type { Position } from "./place";

// AI が登録するときの「同じ場所か」の見分け。友達の場所の写し（place_copies）は元の id で分かるので、これは使わない

export interface Identity {
  readonly name: string;
  readonly position: Position | null;
  readonly area: string | null;
  readonly address: string | null;
  readonly googleUrl: string | null;
}

/** 全角と半角、大文字と小文字、空白や記号の違いを無くした店名 */
export const nameKey = (name: string) => name.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "") || name.trim();

const NEAR_M = 200;

/**
 * 同じリンクか、同じ店名で近い場所。位置が片方に無ければ、エリアか市区町村がはっきり違うときだけ別の店とみなす
 * （二重に登録するより、「もうある」と伝えるほうが直しやすい）
 */
export function samePlace(a: Identity, b: Identity): boolean {
  if (a.googleUrl && a.googleUrl === b.googleUrl) return true;
  if (nameKey(a.name) !== nameKey(b.name)) return false;
  if (a.position && b.position) return metersBetween(a.position, b.position) <= NEAR_M;
  if (a.area && b.area && nameKey(a.area) !== nameKey(b.area) && !a.address?.includes(b.area) && !b.address?.includes(a.area)) return false;
  const [x, y] = [regionOf(a.address).city, regionOf(b.address).city];
  return !(x && y && x !== y);
}

export const dedupeKey = ({ name, position, area }: Identity) => `${nameKey(name)}|${area ? nameKey(area) : ""}|${position ? `${position.lat.toFixed(3)},${position.lon.toFixed(3)}` : ""}`;

const decimals = (n: number) => String(n).split(".")[1]?.length ?? 0;
/** 緯度も経度も小数2桁まで（約1km）の座標は、だいたいの位置とみなしてピンにしない */
export const isCoarse = ({ lat, lon }: Position) => decimals(lat) <= 2 && decimals(lon) <= 2;

if (import.meta.vitest) {
  const { describe, expect, it } = import.meta.vitest;
  const at = (lat: number, lon: number) => ({ lat, lon }) as Position;
  const place = (over: Partial<Identity>): Identity => ({ name: "喫茶 青空", position: null, area: null, address: null, googleUrl: null, ...over });

  describe("samePlace", () => {
    it("ignores width, case, spaces and symbols in names", () => {
      expect(samePlace(place({ name: "ＣＡＦＥ・ABC" }), place({ name: "cafe abc" }))).toBe(true);
      expect(samePlace(place({}), place({ name: "喫茶 夕空" }))).toBe(false);
    });

    it("splits the same name by distance, or by area and city when a position is missing", () => {
      expect(samePlace(place({ position: at(35.6595, 139.7005) }), place({ position: at(35.6601, 139.7008) }))).toBe(true);
      expect(samePlace(place({ position: at(35.6595, 139.7005) }), place({ position: at(35.6895, 139.7005) }))).toBe(false);
      expect(samePlace(place({ area: "渋谷" }), place({ area: "新宿" }))).toBe(false);
      expect(samePlace(place({ area: "渋谷" }), place({ area: "道玄坂", address: "東京都渋谷区道玄坂" }))).toBe(true);
      expect(samePlace(place({ address: "東京都渋谷区道玄坂" }), place({ address: "大阪府大阪市北区" }))).toBe(false);
      expect(samePlace(place({}), place({ position: at(35.6, 139.7), area: "渋谷" }))).toBe(true);
    });

    it("trusts an identical map link", () => {
      expect(samePlace(place({ googleUrl: "https://maps.app.goo.gl/a" }), place({ name: "別名", googleUrl: "https://maps.app.goo.gl/a" }))).toBe(true);
    });
  });

  it("treats two-decimal coordinates as approximate", () => {
    expect(isCoarse(at(35.66, 139.7))).toBe(true);
    expect(isCoarse(at(35.6595, 139.7))).toBe(false);
  });
}
