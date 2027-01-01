import type { PlaceCandidate } from "../../shared/types";
import type { MapUnavailable, SearchError } from "../domain/errors";
import { areaQueries, cityOf, type GoogleUrl, isAllowedGoogleUrl, isGoogleGatePage, type MapsInfo, readMapsUrl, roundedAt, splitNameAndAddress } from "../domain/maps";
import type { Position } from "../domain/place";
import { err, ok, type Result } from "../domain/result";
import { DAY, shift } from "../domain/time";
import type { GeocoderPort, MapsLinksPort, SearchCachePort } from "../ports/search";
import type { Now } from "../ports/system";

/** 店名・住所の検索か、Google マップのリンクの読み取り。質問に答える友達の検索も、これを受け取って使う */
export type SearchPlaces = (query: string) => Promise<Result<PlaceCandidate[], SearchError>>;

const CACHE_DAYS = 30;
const MAX_REDIRECTS = 5;
const MAX_TEXT_QUERY = 100;
const MAX_LINK_QUERY = 2000;

interface Lookup {
  geocoder: GeocoderPort;
  cache: SearchCachePort;
  now: Now;
}

/** 外の検索の結果を30日使い回す。失敗は保存しない */
const cached =
  ({ cache, now }: Lookup) =>
  async (key: string, ask: () => Promise<Result<PlaceCandidate[], MapUnavailable>>) => {
    const hit = await cache.find(key, shift(now(), -CACHE_DAYS * DAY));
    if (hit) return ok(hit);
    const asked = await ask();
    if (asked.ok) await cache.save(key, asked.value, now());
    return asked;
  };

/** 座標の場所の住所を調べる。補助なので、調べられなければ null（登録は止めない） */
export const addressAt =
  (deps: Lookup) =>
  async (at: Position): Promise<string | null> => {
    const [lat, lon] = roundedAt(at);
    const found = await cached(deps)(`@${lat},${lon}`, () => deps.geocoder.reverse(at)).catch(() => null);
    return found?.ok ? (found.value[0]?.address ?? null) : null;
  };

const cacheKeyOf = (query: string) => query.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * リンクを手で辿る。ホップごとに Google のホストか確かめ、違えば取りに行かない（SSRF の境界）。
 * ページの中身は読まず、URL から店名と座標だけを読む
 */
const followToMapsUrl =
  (links: MapsLinksPort) =>
  async (start: GoogleUrl): Promise<Result<MapsInfo | null, MapUnavailable>> => {
    let url: URL = start;
    let last: MapsInfo | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!isAllowedGoogleUrl(url) || isGoogleGatePage(url)) break;
      last = readMapsUrl(url);
      if (last.lat !== null || hop === MAX_REDIRECTS) break;

      const next = await links.nextHop(url);
      if (!next.ok) return next;
      if (!next.value) break;
      url = next.value;
    }
    return ok(last);
  };

export function searchPlaces(deps: Lookup & { links: MapsLinksPort }): SearchPlaces {
  const byText = (query: string) => cached(deps)(cacheKeyOf(query), () => deps.geocoder.search(query));
  const follow = followToMapsUrl(deps.links);
  const address = addressAt(deps);

  /**
   * iPhone の「共有」のリンクには座標が無く、店名と住所しか入っていない。
   * 店名で探して同じ市区町村にあればその位置、無ければ丁目、町、市区町村の順に位置を探す。どれも確かではないので印を付ける
   */
  async function fromNameAndAddress(label: string, link: string): Promise<Result<PlaceCandidate[], MapUnavailable>> {
    const { name, address } = splitNameAndAddress(label);
    const byName = name === address ? ok([]) : await byText(name);
    if (!byName.ok) return byName;
    const hits: PlaceCandidate[] = byName.value;
    const guess = (c: PlaceCandidate, fields: Partial<PlaceCandidate>): PlaceCandidate => ({ ...c, ...fields, googleUrl: link, approximate: true });
    if (!address) return ok(hits.length === 1 ? [guess(hits[0]!, { name })] : hits);

    const found = (c: PlaceCandidate) => ok([guess(c, { name, address })]);
    const city = cityOf(address);
    const shop = hits.find((c) => c.address?.startsWith(city));
    if (shop) return found(shop);
    for (const query of areaQueries(address)) {
      const area = await byText(query);
      if (!area.ok) return area;
      if (area.value[0]) return found(area.value[0]);
    }
    return ok([]);
  }

  async function fromGoogleLink(link: string): Promise<Result<PlaceCandidate[], SearchError>> {
    if ([...link].length > MAX_LINK_QUERY) return err({ kind: "link_too_long" });
    const start = URL.canParse(link) ? new URL(link) : null;
    if (!start || !isAllowedGoogleUrl(start)) return err({ kind: "link_not_google" });

    const followed = await follow(start);
    if (!followed.ok) return followed;
    const found = followed.value;
    if (!found) return ok([]);
    if (found.lat === null || found.lon === null) return found.name ? fromNameAndAddress(found.name, start.href) : ok([]);
    return ok([
      {
        name: found.name ?? "Google マップの場所",
        lat: found.lat,
        lon: found.lon,
        area: null,
        address: await address({ lat: found.lat, lon: found.lon }),
        googleUrl: found.url.href.length <= MAX_LINK_QUERY ? found.url.href : start.href,
      },
    ]);
  }

  return async (input) => {
    const query = input.trim();
    if (!query) return err({ kind: "empty", label: "検索する言葉" });
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(query)) return fromGoogleLink(query);
    if ([...query].length > MAX_TEXT_QUERY) return err({ kind: "too_long", label: "検索する言葉", max: MAX_TEXT_QUERY });
    return byText(query);
  };
}
