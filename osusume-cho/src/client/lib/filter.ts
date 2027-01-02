import type { FriendPlace, OwnerPlace } from "../../shared/types";
import { t } from "../i18n";
import { tagEmoji } from "./catalog";

export type AnyPlace = FriendPlace | OwnerPlace;
export const isOwnerPlace = (p: AnyPlace): p is OwnerPlace => "status" in p;
/** まだ行っていない場所。友達の側に来るのは、リストのリンクだけ */
export const isWant = (p: AnyPlace): boolean => (isOwnerPlace(p) ? p.status === "want" : p.want === true);

/** チップで絞れる項目。1つの場所のエリアは1つだけ */
export type Facet = "area" | "genre" | "scene";
const FACETS = ["area", "genre", "scene"] as const;
const valuesOf = (p: AnyPlace, facet: Facet): string[] => (facet === "area" ? (p.area ? [p.area] : []) : p.tags[facet]);

/** 住所が無く、都道府県が分からない場所のまとまり */
// oxlint-disable-next-line osusume/no-japanese-text -- URL に入る値。画面には t.prefecture を通して出す
export const NO_PREF = "その他";
export const prefOf = (p: AnyPlace) => p.pref ?? NO_PREF;
/** 画面に出す県の名前（「東京」、英語では Tokyo）。値としては「東京都」のまま使う */
export const prefLabel = (pref: string) => t.prefecture(pref);

export interface Filter {
  q: string;
  /** 「神奈川県」か NO_PREF。空なら全部 */
  pref: string;
  area: string[];
  genre: string[];
  scene: string[];
  /** 行った／行きたい。友達の場所には状態が無いので効かない */
  status?: "" | "went" | "want";
  /** AI が追加して、まだ直していないものだけ */
  ai?: boolean;
  /** 「このエリアで絞る」の範囲 [西, 南, 東, 北]。位置の無い場所は外れる */
  bounds?: Bounds | null;
}

export type Bounds = [number, number, number, number];

export const isFiltering = (f: Filter) =>
  f.q.trim() !== "" || f.pref !== "" || f.area.length > 0 || f.genre.length > 0 || f.scene.length > 0 || Boolean(f.status) || Boolean(f.bounds) || Boolean(f.ai);

function boundsFromParam(value: string | null): Bounds | null {
  const n = value?.split(",").map(Number);
  return n?.length === 4 && n.every(Number.isFinite) ? (n as Bounds) : null;
}

const within = (p: AnyPlace, [w, s, e, n]: Bounds) => p.lat !== null && p.lon !== null && p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n;
const matchesStatus = (p: AnyPlace, status: string) => !isOwnerPlace(p) || p.status === status;

export function filterFromParams(params: URLSearchParams): Filter {
  const st = params.get("st");
  return {
    ai: params.get("ai") === "1",
    q: params.get("q") ?? "",
    pref: params.get("pf") ?? "",
    area: params.getAll("a"),
    genre: params.getAll("g"),
    scene: params.getAll("s"),
    status: st === "went" || st === "want" ? st : "",
    bounds: boundsFromParam(params.get("bb")),
  };
}

/** 全角半角・大文字小文字・ひらがなカタカナの違いを無視する */
export function fold(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** 「京都」で東京都の場所が出ないよう、「東京都」は「東京」として比べる */
// oxlint-disable-next-line osusume/no-japanese-text -- 住所と比べるための値で、画面には出ない
const searchable = (text: string) => fold(text).replaceAll("東京都", "東京");

function haystack(p: AnyPlace): string {
  return searchable([p.name, p.note, p.area ?? "", p.pref ?? "", p.city ?? "", ...p.tags.genre, ...p.tags.scene].join("\n"));
}

const haystacks = new WeakMap<AnyPlace, string>();
function hay(p: AnyPlace): string {
  let h = haystacks.get(p);
  if (h === undefined) haystacks.set(p, (h = haystack(p)));
  return h;
}

function matchesText(p: AnyPlace, q: string): boolean {
  const terms = searchable(q).split(/\s+/).filter(Boolean);
  return terms.every((t) => hay(p).includes(t));
}

const matchesFacet = (p: AnyPlace, facet: Facet, selected: string[]) => selected.length === 0 || selected.some((t) => valuesOf(p, facet).includes(t));

/** 種類をまたぐと AND、同じ種類の中は OR。skip を指定すると、その種類の条件だけ無視する（件数を出すため） */
export function applyFilter(places: AnyPlace[], f: Filter, skip?: Facet): AnyPlace[] {
  return places.filter(
    (p) =>
      matchesText(p, f.q) &&
      (!f.status || matchesStatus(p, f.status)) &&
      (!f.ai || (isOwnerPlace(p) && Boolean(p.ai))) &&
      (!f.bounds || within(p, f.bounds)) &&
      (f.pref === "" || prefOf(p) === f.pref) &&
      FACETS.every((facet) => facet === skip || matchesFacet(p, facet, f[facet])),
  );
}

/** 「すべて / 行った / 行きたい」の件数。ほかの条件は掛けたうえで数える */
export function statusCounts(places: AnyPlace[], f: Filter): { all: number; went: number; want: number } {
  const base = applyFilter(places, { ...f, status: "" });
  const want = base.filter((p) => isOwnerPlace(p) && p.status === "want").length;
  return { all: base.length, went: base.length - want, want };
}

export interface ChipCount<K extends Facet = Facet> {
  kind: K;
  name: string;
  count: number;
  selected: boolean;
}

/**
 * チップに並べるタグと件数。件数は「いまの他の条件に、このタグを足したら何件か」。
 * 0 件のタグは、選択中でない限り出さない（押しても空になる行き止まりを作らない）
 */
export function chipCounts<K extends Facet>(places: AnyPlace[], f: Filter, kinds: readonly K[]): ChipCount<K>[] {
  const out: ChipCount<K>[] = [];
  for (const kind of kinds) {
    const base = applyFilter(places, f, kind);
    const counts = new Map<string, number>();
    for (const p of base) for (const t of valuesOf(p, kind)) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const name of f[kind]) if (!counts.has(name)) counts.set(name, 0);
    for (const [name, count] of counts) out.push({ kind, name, count, selected: f[kind].includes(name) });
  }
  return out.sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || b.count - a.count || a.name.localeCompare(b.name, "ja"));
}

/** 都道府県と件数。多い順で、「その他」は最後 */
export function prefCounts(places: AnyPlace[]): { pref: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const p of places) counts.set(prefOf(p), (counts.get(prefOf(p)) ?? 0) + 1);
  return [...counts]
    .map(([pref, count]) => ({ pref, count }))
    .sort((a, b) => Number(a.pref === NO_PREF) - Number(b.pref === NO_PREF) || b.count - a.count || a.pref.localeCompare(b.pref, "ja"));
}

/** 写真の代わりと、地図のピンに出す絵文字。最初に見つかったタグのもの */
export function placeEmoji(p: AnyPlace): string {
  for (const kind of ["genre", "scene"] as const) {
    for (const name of p.tags[kind]) {
      const emoji = tagEmoji(kind, name);
      if (emoji) return emoji;
    }
  }
  return "📍";
}

/** 「すべての場所」を、この条件で開く */
export function queryForFilter(f: Filter): string {
  const params = new URLSearchParams({ l: "all" });
  if (f.q.trim()) params.set("q", f.q.trim());
  if (f.pref) params.set("pf", f.pref);
  for (const a of f.area) params.append("a", a);
  for (const g of f.genre) params.append("g", g);
  for (const s of f.scene) params.append("s", s);
  return `?${params}`;
}

if (import.meta.vitest) {
  const { expect, it } = import.meta.vitest;

  const place = (id: string, pref: string | null, city: string | null, area: string | null) => ({ id, name: id, note: "", pref, city, area, tags: { genre: [], scene: [] } }) as unknown as AnyPlace;
  const places = [
    place("中華街", "神奈川県", "横浜市", "中華街"),
    place("赤レンガ", "神奈川県", "横浜市", "みなとみらい"),
    place("箱根神社", "神奈川県", "箱根町", "箱根"),
    place("喫茶", "東京都", "渋谷区", "渋谷"),
    place("鴨川", "京都府", "京都市", "京都"),
    place("どこか", null, null, null),
  ];
  const find = (f: Partial<Filter>) => applyFilter(places, { q: "", pref: "", area: [], genre: [], scene: [], ...f }).map((p) => p.id);

  it("narrows by prefecture and area, and treats several areas as either", () => {
    expect(find({ pref: "神奈川県" })).toEqual(["中華街", "赤レンガ", "箱根神社"]);
    expect(find({ pref: "神奈川県", area: ["箱根", "中華街"] })).toEqual(["中華街", "箱根神社"]);
    expect(find({ pref: "その他" })).toEqual(["どこか"]);
  });

  it("finds the whole city by name even after it is split into areas", () => {
    expect(find({ q: "横浜" })).toEqual(["中華街", "赤レンガ"]);
    expect(find({ q: "神奈川県" })).toHaveLength(3);
  });

  it("does not take 東京都 for 京都", () => {
    expect(find({ q: "京都" })).toEqual(["鴨川"]);
    expect(find({ q: "東京都" })).toEqual(["喫茶"]);
  });

  it("counts prefectures, unknown last, and areas inside the chosen one", () => {
    expect(prefCounts(places).map((p) => [p.pref, p.count])).toEqual([["神奈川県", 3], ["京都府", 1], ["東京都", 1], ["その他", 1]]);
    const areas = chipCounts(places, { q: "", pref: "神奈川県", area: ["箱根"], genre: [], scene: [] }, ["area"]);
    expect(areas.map((a) => [a.name, a.count, a.selected])).toEqual(expect.arrayContaining([["箱根", 1, true], ["中華街", 1, false]]));
    expect(areas).toHaveLength(3);
  });

  it("filters by 行った／行きたい and by the visible area, and counts each status with the other filters", () => {
    const own = (id: string, status: "went" | "want", lat: number | null, lon: number | null, name = id) =>
      ({ id, name, status, lat, lon, note: "", area: null, pref: null, city: null, tags: { genre: [], scene: [] } }) as unknown as AnyPlace;
    const mine = [own("a", "went", 35.6, 139.7, "珈琲 a"), own("b", "want", 35.7, 139.8, "珈琲 b"), own("c", "want", 34.0, 135.0), own("d", "went", null, null)];
    const base = { q: "", pref: "", area: [], genre: [], scene: [] };
    const ids = (f: Partial<Filter>) => applyFilter(mine, { ...base, ...f }).map((p) => p.id);
    expect(ids({ status: "want" })).toEqual(["b", "c"]);
    expect(ids({ bounds: [139, 35, 140, 36] })).toEqual(["a", "b"]);
    expect(ids({ bounds: [139, 35, 140, 36], status: "want" })).toEqual(["b"]);
    expect(statusCounts(mine, { ...base, status: "want" })).toEqual({ all: 4, went: 2, want: 2 });
    expect(statusCounts(mine, { ...base, q: "珈琲" })).toEqual({ all: 2, went: 1, want: 1 });
    expect(filterFromParams(new URLSearchParams("st=want&bb=1,2,3,4"))).toMatchObject({ status: "want", bounds: [1, 2, 3, 4] });
    expect(filterFromParams(new URLSearchParams("st=x&bb=1,2"))).toMatchObject({ status: "", bounds: null });
  });
}
