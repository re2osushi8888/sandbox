import { PREFECTURES } from "../shared/region";
import type { PlaceCandidate } from "../shared/types";
import { badRequest, type Fetcher, HttpError } from "./http";
import { isAllowedGoogleUrl, isGoogleGatePage } from "./maps";

// 地図の検索サービスが使えないとき、画面にそのまま出す
const UPSTREAM_DOWN =
  "地図の検索につながりませんでした。しばらくしてからもう一度試すか、地図を押してピンを置いて登録してください。";

export const NOMINATIM_HOST = "nominatim.openstreetmap.org";
// Nominatim の利用ポリシーは、連絡先が分かる User-Agent を求める。個人名やメールは入れない
const USER_AGENT = "osusume-cho-local-dev";
const CACHE_DAYS = 30;
const MAX_REDIRECTS = 5;

export const MAX_TEXT_QUERY = 100;
export const MAX_LINK_QUERY = 2000;

/** 店名（または住所）の検索か、Google マップのリンクの読み取り。upstream が落ちていれば 502 */
export async function searchPlaces(
  q: string,
  env: Pick<Cloudflare.Env, "DB">,
  fetcher: Fetcher,
): Promise<PlaceCandidate[]> {
  const query = q.trim();
  if (!query) throw badRequest("検索する言葉を入力してください");
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(query)) return fromGoogleLink(query, env, fetcher);
  if ([...query].length > MAX_TEXT_QUERY) throw badRequest(`検索する言葉は${MAX_TEXT_QUERY}文字までです`);
  return fromText(query, env, fetcher);
}

// ---- 文字での検索（Nominatim） ----

const normalize = (query: string) => query.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

function fromText(query: string, env: Pick<Cloudflare.Env, "DB">, fetcher: Fetcher): Promise<PlaceCandidate[]> {
  return nominatim("search", { q: query, countrycodes: "jp", limit: "8" }, normalize(query), env, fetcher);
}

/** 座標の場所の住所を調べる。補助なので、調べられなければ null（登録は止めない） */
export async function addressAt(lat: number, lon: number, env: Pick<Cloudflare.Env, "DB">, fetcher: Fetcher): Promise<string | null> {
  const [y, x] = [lat.toFixed(4), lon.toFixed(4)];
  // zoom 16 は道路の単位。建物の名前までは要らない
  const [hit] = await nominatim("reverse", { lat: y, lon: x, zoom: "16" }, `@${y},${x}`, env, fetcher).catch(() => []);
  return hit?.address ?? null;
}

/** Nominatim を呼び、結果を30日使い回す */
async function nominatim(path: "search" | "reverse", params: Record<string, string>, key: string, env: Pick<Cloudflare.Env, "DB">, fetcher: Fetcher): Promise<PlaceCandidate[]> {
  const oldest = new Date(Date.now() - CACHE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const cached = await env.DB.prepare("SELECT results FROM search_cache WHERE query = ? AND fetched_at > ?")
    .bind(key, oldest)
    .first<{ results: string }>();
  if (cached) return JSON.parse(cached.results) as PlaceCandidate[];

  const url = new URL(`https://${NOMINATIM_HOST}/${path}`);
  url.search = new URLSearchParams({ ...params, format: "jsonv2", addressdetails: "1", "accept-language": "ja" }).toString();

  let payload: unknown;
  try {
    const res = await fetcher(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`Nominatim ${res.status}`);
    payload = await res.json();
  } catch (error) {
    console.error("Nominatim の検索に失敗しました", error);
    throw new HttpError(502, UPSTREAM_DOWN);
  }
  // reverse は配列ではなく1件だけを返す
  const items = path === "reverse" ? [payload] : payload;
  if (!Array.isArray(items)) throw new HttpError(502, UPSTREAM_DOWN);

  const candidates = items.flatMap((item) => toCandidate(item) ?? []);
  await env.DB.prepare("INSERT OR REPLACE INTO search_cache (query, results, fetched_at) VALUES (?, ?, ?)")
    .bind(key, JSON.stringify(candidates), new Date().toISOString())
    .run();
  return candidates;
}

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

// ---- Google マップのリンク ----

async function fromGoogleLink(link: string, env: Pick<Cloudflare.Env, "DB">, fetcher: Fetcher): Promise<PlaceCandidate[]> {
  if ([...link].length > MAX_LINK_QUERY) throw badRequest("リンクが長すぎます");
  const start = URL.canParse(link) ? new URL(link) : null;
  if (!start || !isAllowedGoogleUrl(start)) {
    throw badRequest("Google マップの https のリンクだけ読み取れます");
  }

  const found = await followToMapsUrl(start, fetcher);
  if (!found) return [];
  if (found.lat !== null && found.lon !== null) {
    const googleUrl = found.url.href.length <= MAX_LINK_QUERY ? found.url.href : start.href;
    return [
      {
        name: found.name ?? "Google マップの場所",
        lat: found.lat,
        lon: found.lon,
        area: null,
        address: await addressAt(found.lat, found.lon, env, fetcher),
        googleUrl,
      },
    ];
  }
  return found.name ? fromNameAndAddress(found.name, start.href, env, fetcher) : [];
}

/** 「店名、〒150-0042 東京都渋谷区宇田川町２１−６」を店名と住所に分ける。「〒… 住所 店名」の順のこともある */
export function splitNameAndAddress(raw: string): { name: string; address: string | null } {
  const label = raw.normalize("NFKC").replace(/[−‐–ー](?=\d)/g, "-").trim();
  const clean = (part: string) => part.replace(/(^|[、,\s])日本(?=[、,\s]|$)/g, " ").replace(/^[、,\s]+|[、,\s]+$/g, "");
  const postal = /〒?\d{3}-\d{4}/.exec(label);
  // 郵便番号が無ければ、最後に出てくる都道府県名から後ろを住所とみなす（店名に「東京都」が入っていることがある）
  const at = postal?.index ?? Math.max(...PREFECTURES.map((p) => label.lastIndexOf(p)));
  if (at < 0) return { name: clean(label), address: null };
  const name = clean(label.slice(0, at));
  const address = clean(label.slice(at + (postal?.[0].length ?? 0)));
  if (name) return { name, address };
  const tail = /^(\S*\d\S*)\s+(.+)$/.exec(address);
  return tail ? { name: tail[2]!, address: tail[1]! } : { name: address, address };
}

/**
 * iPhone の「共有」のリンクには座標が無く、店名と住所しか入っていない。
 * 店名で探して同じ市区町村にあればその位置、無ければ丁目、町、市区町村の順に位置を探す。どれも確かではないので印を付ける
 */
async function fromNameAndAddress(label: string, link: string, env: Pick<Cloudflare.Env, "DB">, fetcher: Fetcher): Promise<PlaceCandidate[]> {
  const { name, address } = splitNameAndAddress(label);
  const byName = name === address ? [] : await fromText(name, env, fetcher);
  if (!address) return byName.length === 1 ? [{ ...byName[0]!, name, googleUrl: link, approximate: true }] : byName;

  const city = /^.{2,3}[都道府県].+?[市区町村]/.exec(address)?.[0] ?? address;
  const found = (c: PlaceCandidate | undefined): PlaceCandidate[] => (c ? [{ ...c, name, address, googleUrl: link, approximate: true }] : []);
  const shop = byName.find((c) => c.address?.startsWith(city));
  if (shop) return found(shop);
  const block = /^\D+\d+(?=丁目|-\d+-\d)/.exec(address)?.[0];
  const town = /^\D+/.exec(address)?.[0].trim();
  for (const query of new Set([block && `${block}丁目`, town, city])) {
    if (!query) continue;
    const [hit] = await fromText(query, env, fetcher);
    if (hit) return found(hit);
  }
  return [];
}

interface MapsInfo {
  url: URL;
  name: string | null;
  lat: number | null;
  lon: number | null;
}

/**
 * リンクを手で辿る。ホップごとに Google のホストか確かめ、違えば取りに行かない（SSRF の境界）。
 * ページの中身は読まず、URL から店名と座標だけを読む
 */
async function followToMapsUrl(start: URL, fetcher: Fetcher): Promise<MapsInfo | null> {
  let url = start;
  let last: MapsInfo | null = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedGoogleUrl(url) || isGoogleGatePage(url)) return last;
    last = readMapsUrl(url);
    if (last.lat !== null || hop === MAX_REDIRECTS) return last;

    let res: Response;
    try {
      res = await fetcher(url, { redirect: "manual", signal: AbortSignal.timeout(8_000) });
    } catch (error) {
      console.error("Google マップのリンクを辿れませんでした", error);
      throw new HttpError(502, UPSTREAM_DOWN);
    }
    await res.body?.cancel();
    const location = res.headers.get("Location");
    if (res.status < 300 || res.status >= 400 || !location || !URL.canParse(location, url)) return last;
    url = new URL(location, url);
  }
  return last;
}

const NUMBER = String.raw`-?\d{1,3}(?:\.\d+)?`;
const PAIR = new RegExp(String.raw`^\s*(${NUMBER})\s*,\s*(${NUMBER})\s*$`);
const PIN = new RegExp(String.raw`!3d(${NUMBER})!4d(${NUMBER})`);
const CENTER = new RegExp(String.raw`@(${NUMBER}),(${NUMBER})`);

function decode(value: string): string {
  try {
    return decodeURIComponent(value.replaceAll("+", " ")).trim();
  } catch {
    return "";
  }
}

/** URL から店名と座標を読む。座標は `!3d..!4d..`（ピンの位置）を `@lat,lon`（地図の中心）より先に見る */
export function readMapsUrl(url: URL): MapsInfo {
  const placeName = /\/maps\/place\/([^/]+)/.exec(url.pathname)?.[1];
  const fromPath = placeName ? decode(placeName) : "";
  const fromQuery = decode(url.searchParams.get("q") ?? url.searchParams.get("query") ?? "");
  const raw = url.pathname + url.search;

  const [lat, lon] = [PIN.exec(raw), CENTER.exec(raw), PAIR.exec(fromQuery), PAIR.exec(fromPath)]
    .map((match) => match && ([Number(match[1]), Number(match[2])] as const))
    .find((pair) => pair && Math.abs(pair[0]) <= 90 && Math.abs(pair[1]) <= 180) ?? [null, null];
  const name = [fromPath, fromQuery].find((value) => value && !PAIR.test(value)) ?? null;
  return { url, name, lat, lon };
}
