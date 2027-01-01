import type { FriendPlace, OwnerPlace } from "../../shared/types";
import { tagEmoji } from "./catalog";

export type AnyPlace = FriendPlace | OwnerPlace;
export const isOwnerPlace = (p: AnyPlace): p is OwnerPlace => "status" in p;

/** チップで絞れる項目。1つの場所のエリアは1つだけ */
export type Facet = "area" | "genre" | "scene";
const FACETS = ["area", "genre", "scene"] as const;
const valuesOf = (p: AnyPlace, facet: Facet): string[] => (facet === "area" ? (p.area ? [p.area] : []) : p.tags[facet]);

/** 住所が無く、都道府県が分からない場所のまとまり */
export const NO_PREF = "その他";
export const prefOf = (p: AnyPlace) => p.pref ?? NO_PREF;
/** 「東京都」→「東京」。北海道はそのまま */
export const prefLabel = (pref: string) => pref.replace(/[都府県]$/, "");

export interface Filter {
  q: string;
  /** 「神奈川県」か NO_PREF。空なら全部 */
  pref: string;
  area: string[];
  genre: string[];
  scene: string[];
}

export const isFiltering = (f: Filter) => f.q.trim() !== "" || f.pref !== "" || f.area.length > 0 || f.genre.length > 0 || f.scene.length > 0;

export function filterFromParams(params: URLSearchParams): Filter {
  return { q: params.get("q") ?? "", pref: params.get("pf") ?? "", area: params.getAll("a"), genre: params.getAll("g"), scene: params.getAll("s") };
}

/** 全角半角・大文字小文字・ひらがなカタカナの違いを無視する */
export function fold(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** 「京都」で東京都の場所が出ないよう、「東京都」は「東京」として比べる */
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
    (p) => matchesText(p, f.q) && (f.pref === "" || prefOf(p) === f.pref) && FACETS.every((facet) => facet === skip || matchesFacet(p, facet, f[facet])),
  );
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
