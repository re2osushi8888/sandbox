import { PREFECTURES } from "../../shared/region";
import type { Brand } from "./ids";
import type { Position } from "./place";

/** 受け付けてよい Google のホストだと確かめた URL。取りに行けるのは、この型だけ */
export type GoogleUrl = Brand<URL, "GoogleUrl">;

// Google マップのリンクとして受け付ける https のホスト。入力の検証と、リダイレクトを辿る前の確認で同じ判定を使う
const GOOGLE_DOMAINS = ["google.com", "google.co.jp"];
const GOOGLE_EXACT_HOSTS = ["maps.app.goo.gl", "goo.gl"];

export function isAllowedGoogleUrl(url: URL): url is GoogleUrl {
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return false;
  const host = url.hostname.toLowerCase();
  return (
    GOOGLE_EXACT_HOSTS.includes(host) ||
    GOOGLE_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))
  );
}

/** ログインや同意の画面。ここへ飛ばされたら中身は読めないので「見つからない」として扱う */
export function isGoogleGatePage(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return /^(accounts|consent|myaccount)\./.test(host) || url.pathname.startsWith("/sorry");
}

/** Google マップのリンク。登録されていなければ店名（と座標）から作る */
export function mapsUrlOf({ googleUrl, name, position }: { googleUrl: string | null; name: string; position: { lat: number; lon: number } | null }): string {
  if (googleUrl) return googleUrl;
  const encoded = encodeURIComponent(name);
  return position
    ? `https://www.google.com/maps/search/${encoded}/@${position.lat},${position.lon},17z`
    : `https://www.google.com/maps/search/?api=1&query=${encoded}`;
}

// ---- リンクや住所の読み取り ----

export interface MapsInfo {
  url: URL;
  name: string | null;
  lat: Position["lat"] | null;
  lon: Position["lon"] | null;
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
  // 範囲は上で確かめた
  return { url, name, lat: lat as MapsInfo["lat"], lon: lon as MapsInfo["lon"] };
}

/** 住所を調べるときの座標の丸め方（約10m） */
export const roundedAt = ({ lat, lon }: Position) => [lat.toFixed(4), lon.toFixed(4)] as const;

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

/** 住所の市区町村まで。読み取れなければ住所そのまま */
export const cityOf = (address: string) => /^.{2,3}[都道府県].+?[市区町村]/.exec(address)?.[0] ?? address;

/** 住所から位置を探すときの言葉。細かい順に、丁目、町、市区町村 */
export function areaQueries(address: string): string[] {
  const block = /^\D+\d+(?=丁目|-\d+-\d)/.exec(address)?.[0];
  const town = /^\D+/.exec(address)?.[0].trim();
  return [...new Set([block && `${block}丁目`, town, cityOf(address)])].filter((query): query is string => Boolean(query));
}

if (import.meta.vitest) {
  const { expect, it } = import.meta.vitest;

  it("parses URLs in isolation", () => {
    expect(readMapsUrl(new URL("https://www.google.com/maps?q=Foo+Bar"))).toMatchObject({ name: "Foo Bar", lat: null });
    expect(readMapsUrl(new URL("https://www.google.com/maps/@99,200,1z"))).toMatchObject({ lat: null, lon: null });
  });

  it.each([
    ["スタバ 渋谷店、〒150-0042 東京都渋谷区宇田川町２１−６", "スタバ 渋谷店", "東京都渋谷区宇田川町21-6"],
    ["東京都庁, 日本、〒163-8001 東京都新宿区西新宿２丁目８−１", "東京都庁", "東京都新宿区西新宿2丁目8-1"],
    ["〒150-0042 東京都渋谷区宇田川町２１−６ スタバ 渋谷店", "スタバ 渋谷店", "東京都渋谷区宇田川町21-6"],
    ["喫茶ひだまり 京都府京都市中京区道祐町140", "喫茶ひだまり", "京都府京都市中京区道祐町140"],
    ["ラーメン二郎", "ラーメン二郎", null],
  ])("splits %s", (raw, name, address) => {
    expect(splitNameAndAddress(raw)).toEqual({ name, address });
  });

  it("looks for a position from the block, then the town, then the city", () => {
    expect(areaQueries("東京都渋谷区宇田川町21-6")).toEqual(["東京都渋谷区宇田川町", "東京都渋谷区"]);
    expect(areaQueries("東京都新宿区西新宿2丁目8-1")).toEqual(["東京都新宿区西新宿2丁目", "東京都新宿区西新宿", "東京都新宿区"]);
  });
}
