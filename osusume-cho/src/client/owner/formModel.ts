import type { OwnerPlace, PlacePatch, Tags } from "../../shared/types";
import { currentMonth } from "../lib/format";

// 追加・編集・「行った！」のフォームの値と、サーバーへ送る差分

export type FlowMode =
  /** listId はリストを開いたまま ＋ を押したとき。そのリストを選んだ状態で始める */
  | { kind: "new"; listId: string | null }
  | { kind: "edit"; place: OwnerPlace } | { kind: "went"; place: OwnerPlace };

export interface FormState {
  status: "went" | "want";
  name: string;
  area: string;
  note: string;
  reason: string;
  sourceName: string;
  genre: string[];
  scene: string[];
  visitedMonth: string;
  visibility: "private" | "friends";
}

/** 新しい場所の空のフォーム。月は開いた時点で決める（読み込み時に固定しない） */
export const blankForm = (now = new Date()): FormState => ({
  status: "went",
  name: "",
  area: "",
  note: "",
  reason: "",
  sourceName: "",
  genre: [],
  scene: [],
  visitedMonth: currentMonth(now),
  visibility: "private",
});

/** サーバーにある値をそのままフォームの形にしたもの。差分と下書きの合流は、これを基準にする */
export function loadedForm(p: OwnerPlace): FormState {
  return {
    status: p.status,
    name: p.name,
    area: p.area ?? "",
    note: p.note,
    reason: p.reason,
    sourceName: p.sourceName ?? "",
    genre: [...p.tags.genre],
    scene: [...p.tags.scene],
    visitedMonth: p.visitedMonth ?? "",
    visibility: p.visibility,
  };
}

/** フォームを開いたときの値。「行った！」は一言を空から始める（友達の言葉 reason は写さない）。月が無い「行った」は無いまま */
export function startForm(mode: Exclude<FlowMode, { kind: "new"; listId: string | null }>, now = new Date()): FormState {
  const loaded = loadedForm(mode.place);
  if (mode.kind === "went") return { ...loaded, status: "went", note: "", visitedMonth: currentMonth(now), visibility: "private" };
  if (loaded.status === "want") return { ...loaded, visitedMonth: currentMonth(now), visibility: "private" };
  return loaded;
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((t) => b.includes(t));

/** 読み込んだ値から変えた項目だけ。変えていない項目は送らない（その間にほかで変わった値を戻さない） */
export function buildPatch(loaded: FormState, form: FormState): PlacePatch {
  const patch: PlacePatch = {};
  const name = form.name.trim();
  if (name !== loaded.name) patch.name = name;
  if (form.area.trim() !== loaded.area.trim()) patch.area = form.area.trim() || null;
  const statusChanged = form.status !== loaded.status;
  if (statusChanged) patch.status = form.status;
  if (form.status === "went") {
    if (statusChanged || form.note.trim() !== loaded.note.trim()) patch.note = form.note.trim();
    if (statusChanged || form.visitedMonth !== loaded.visitedMonth) patch.visitedMonth = form.visitedMonth || null;
  } else {
    if (form.reason.trim() !== loaded.reason.trim()) patch.reason = form.reason.trim();
    if (form.sourceName.trim() !== loaded.sourceName.trim()) patch.sourceName = form.sourceName.trim() || null;
  }
  const tags: Partial<Tags> = {};
  if (!sameSet(form.genre, loaded.genre)) tags.genre = form.genre;
  if (!sameSet(form.scene, loaded.scene)) tags.scene = form.scene;
  if (tags.genre || tags.scene) patch.tags = tags;
  return patch;
}

/**
 * 作れたかどうか分からなかった場所が、できていたときに送る差分。押し直すまでに直した内容を落とさない。
 * 公開範囲は、写真がすべて送れてから切り替えるので入れない
 */
export function adoptedPatch(saved: OwnerPlace, form: FormState, spot: { lat: number | null; lon: number | null; address: string | null; googleUrl: string | null }): PlacePatch {
  const patch = buildPatch(loadedForm(saved), { ...form, visibility: saved.visibility });
  if (spot.lat !== saved.lat || spot.lon !== saved.lon) Object.assign(patch, { lat: spot.lat, lon: spot.lon, ...(spot.googleUrl ? { googleUrl: spot.googleUrl } : {}) });
  if (spot.address !== saved.address) patch.address = spot.address;
  return patch;
}

const LABEL: Record<keyof FormState, string> = {
  status: "状態",
  name: "店名",
  area: "エリア",
  note: "一言",
  reason: "気になった理由",
  sourceName: "教えてくれた人",
  genre: "ジャンル",
  scene: "シーン",
  visitedMonth: "行った月",
  visibility: "公開範囲",
};

/**
 * 古い下書きを、いまのサーバーの値の上に重ねる。下書きを作ったときの値（savedLoaded）から変えた項目だけが、
 * 入力した内容として残る。触っていない項目はいまのサーバーの値に従う（古い値で戻さない）。
 * タグは足した分・外した分だけを重ねる。同じ文字の項目がほかでも変わっていたときは、入力を残して知らせる
 */
export function mergeForm(savedLoaded: FormState, saved: FormState, current: FormState): { form: FormState; conflicts: string[] } {
  const form: FormState = { ...current };
  const conflicts: string[] = [];
  for (const key of ["status", "name", "area", "note", "reason", "sourceName", "visitedMonth", "visibility"] as const) {
    if (saved[key] === savedLoaded[key]) continue;
    (form[key] as string) = saved[key];
    if (current[key] !== savedLoaded[key] && current[key] !== saved[key]) conflicts.push(LABEL[key]);
  }
  for (const key of ["genre", "scene"] as const) {
    if (sameSet(saved[key], savedLoaded[key])) continue;
    const added = saved[key].filter((t) => !savedLoaded[key].includes(t));
    const removed = savedLoaded[key].filter((t) => !saved[key].includes(t));
    form[key] = [...new Set([...current[key], ...added])].filter((t) => !removed.includes(t));
  }
  return { form, conflicts };
}

export const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
