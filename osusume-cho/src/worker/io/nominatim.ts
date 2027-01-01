import { PREFECTURES } from "../../shared/region";
import type { PlaceCandidate } from "../../shared/types";
import type { MapUnavailable } from "../domain/errors";
import { roundedAt } from "../domain/maps";
import { err, ok, type Result } from "../domain/result";
import type { GeocoderPort } from "../ports/search";
import type { Fetcher } from "../ports/system";
import { NOMINATIM_HOST } from "./spaced";

// Nominatim の利用ポリシーは、連絡先が分かる User-Agent を求める。個人名やメールは入れない
const USER_AGENT = "osusume-cho-local-dev";

interface NominatimItem {
  lat?: unknown;
  lon?: unknown;
  name?: unknown;
  display_name?: unknown;
  address?: Record<string, unknown>;
}

// 駅・町の単位を先に、なければ区や市を使う
const AREA_KEYS = ["quarter", "suburb", "neighbourhood", "city_district", "city", "town", "village"];
// 住所は大きい単位から並べる。国・郵便番号・地方名・道路名（POI では「タクシー乗り場」など住所でない名前が来る）は入れない
const ADDRESS_KEYS = ["state", "province", "county", "city", "town", "village", "city_district", "suburb", "quarter", "neighbourhood", "house_number"];

function toCandidate(item: unknown): PlaceCandidate | null {
  if (typeof item !== "object" || item === null) return null;
  const { lat, lon, name, display_name, address = {} } = item as NominatimItem;
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    return null;
  }
  const part = (key: string) => (typeof address[key] === "string" ? address[key].trim() : "");
  const label = (typeof name === "string" && name.trim()) || (typeof display_name === "string" ? display_name.split(",")[0]?.trim() : "");
  if (!label) return null;

  // 都道府県を ISO3166-2-lvl4 の "JP-13" だけで返すことがある
  const prefecture = PREFECTURES[Number(/^JP-(\d+)$/.exec(part("ISO3166-2-lvl4"))?.[1]) - 1] ?? "";
  // 「芝公園」と「芝公園四丁目」のように次の要素に含まれる名前は、重ならないよう前を省く
  // （県は province にも入っているので、先に同じものを1つにまとめる）
  const parts = [...new Set([prefecture, ...ADDRESS_KEYS.map(part)])].filter(Boolean).filter((value, index, all) => !all[index + 1]?.startsWith(value));
  const area = AREA_KEYS.map(part).find(Boolean);
  return {
    name: label,
    lat: latitude,
    lon: longitude,
    area: area ?? null,
    address: parts.length ? parts.join("") : null,
    googleUrl: null,
  };
}

/** 外に送るのは、検索する言葉か座標だけ。fetcher には、1秒に1回までにしたもの（spaced）を渡す */
export function nominatim(fetcher: Fetcher): GeocoderPort {
  const ask = async (path: "search" | "reverse", params: Record<string, string>): Promise<Result<PlaceCandidate[], MapUnavailable>> => {
    const url = new URL(`https://${NOMINATIM_HOST}/${path}`);
    url.search = new URLSearchParams({ ...params, format: "jsonv2", addressdetails: "1", "accept-language": "ja" }).toString();

    let payload: unknown;
    try {
      const res = await fetcher(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`Nominatim ${res.status}`);
      payload = await res.json();
    } catch (error) {
      console.error("Nominatim の検索に失敗しました", error);
      return err({ kind: "map_unavailable" });
    }
    // reverse は配列ではなく1件だけを返す
    const items = path === "reverse" ? [payload] : payload;
    if (!Array.isArray(items)) return err({ kind: "map_unavailable" });
    return ok(items.flatMap((item) => toCandidate(item) ?? []));
  };

  return {
    search: (query) => ask("search", { q: query, countrycodes: "jp", limit: "8" }),
    reverse: (at) => {
      const [lat, lon] = roundedAt(at);
      // zoom 16 は道路の単位。建物の名前までは要らない
      return ask("reverse", { lat, lon, zoom: "16" });
    },
  };
}
