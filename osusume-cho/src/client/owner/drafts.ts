import { store } from "../lib/device";
import { blankForm, type FlowMode, type FormState, loadedForm, mergeForm, sameValue, startForm } from "./formModel";

// 下書き（localStorage）。場所ごとに別の鍵にして、作成済みの場所を新しい場所と取り違えない

export interface Spot {
  lat: number | null;
  lon: number | null;
  address: string | null;
  googleUrl: string | null;
}
export interface Draft {
  step: "find" | "pin" | "form";
  query: string;
  form: FormState;
  spot: Spot;
  /** 作成済みの場所。新しい場所の下書きには入れない（作ったら、その場所の下書きへ移す） */
  placeId: string | null;
  /** サーバーにある値（差分を作る基準） */
  loaded: FormState | null;
  /** 開いたときのフォームの値（入力したかどうかの基準） */
  started: FormState;
  /** 入れる（true）・外す（false）を選んだリスト。触っていないリストは入れない（ほかで変えた分を戻さない） */
  lists: Record<string, boolean>;
}

export const NO_SPOT: Spot = { lat: null, lon: null, address: null, googleUrl: null };

export const draftKey = (mode: FlowMode, createdId: string | null = null): string =>
  mode.kind === "new" ? (createdId ? `osusume:draft:edit:${createdId}` : "osusume:draft:new") : `osusume:draft:${mode.kind}:${mode.place.id}`;

/** 開いたときのリストの選択 */
export const startLists = (mode: FlowMode): Record<string, boolean> => (mode.kind === "new" && mode.listId ? { [mode.listId]: true } : {});

export function initialDraft(mode: FlowMode): Draft {
  if (mode.kind === "new") {
    const form = blankForm();
    return { step: "find", query: "", form, spot: NO_SPOT, placeId: null, loaded: null, started: form, lists: startLists(mode) };
  }
  const p = mode.place;
  const form = startForm(mode);
  return { step: "form", query: "", placeId: p.id, loaded: loadedForm(p), started: form, form, lists: {}, spot: { lat: p.lat, lon: p.lon, address: p.address, googleUrl: null } };
}

export interface Loaded {
  draft: Draft;
  restored: boolean;
  /** ほかでも変わっていた項目（入力を残している） */
  conflicts: string[];
}

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

const isChoice = (v: unknown): v is Record<string, boolean> => typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "boolean");

/** 壊れた下書きで画面が開けなくならないよう、形を確かめる（localStorage は誰でも書き換えられる） */
function isForm(v: unknown): v is FormState {
  const f = v as FormState | null;
  return (
    typeof f === "object" && f !== null && ["name", "area", "note", "reason", "sourceName", "visitedMonth"].every((k) => typeof f[k as keyof FormState] === "string") &&
    (f.status === "went" || f.status === "want") && (f.visibility === "private" || f.visibility === "friends") && strings(f.genre) && strings(f.scene)
  );
}

/** 古い版の下書きには、フォームにエリアが無い（地図で選んだ位置のほうに入っていた）。触っていないものとして足す */
function withArea(saved: Draft | null): Draft | null {
  if (!saved || typeof saved !== "object") return null;
  const area = (saved.spot as { area?: string | null } | null)?.area ?? "";
  const add = (form: FormState) => (form && typeof form === "object" ? { ...form, area: form.area ?? area } : form);
  return { ...saved, form: add(saved.form), started: add(saved.started) };
}

export function loadDraft(mode: FlowMode): Loaded {
  const fresh = initialDraft(mode);
  const key = draftKey(mode);
  const saved = withArea(store.get<Draft>(key));
  if (saved === null) return { draft: fresh, restored: false, conflicts: [] };
  if (!isForm(saved.form) || typeof saved.spot !== "object" || saved.spot === null || typeof saved.query !== "string" || !["find", "pin", "form"].includes(saved.step)) {
    store.remove(key);
    return { draft: fresh, restored: false, conflicts: [] };
  }

  const lists = isChoice(saved.lists) ? saved.lists : fresh.lists;
  if (mode.kind === "new") {
    // 古い版は、作成済みの場所を新しい場所の下書きに入れていた。取り違えないよう、その場所の続きとして分ける
    if (saved.placeId) {
      store.set(draftKey(mode, saved.placeId), { ...saved, loaded: null, started: isForm(saved.started) ? saved.started : blankForm() });
      markUnfinished({ placeId: saved.placeId, name: saved.form.name, at: new Date().toISOString() });
      store.remove(key);
      return { draft: fresh, restored: false, conflicts: [] };
    }
    const draft: Draft = { ...fresh, ...saved, lists, placeId: null, loaded: null, started: isForm(saved.started) ? saved.started : fresh.started };
    const changed = !sameValue(draft.form, draft.started) || draft.query.trim() !== "" || !sameValue(draft.spot, NO_SPOT) || !sameValue(draft.lists, fresh.lists);
    if (!changed) store.remove(key);
    return { draft: changed ? draft : fresh, restored: changed, conflicts: [] };
  }

  // 編集・「行った！」: 下書きを作ったあとにサーバーの値が変わっていても、触っていない項目は戻さない
  if (!isForm(saved.started)) {
    store.remove(key); // 基準が無い古い下書きは重ねられない（古い値で戻してしまう）
    return { draft: fresh, restored: false, conflicts: [] };
  }
  const { form, conflicts } = mergeForm(saved.started, saved.form, fresh.form);
  if (sameValue(form, fresh.form) && sameValue(lists, {})) {
    store.remove(key);
    return { draft: fresh, restored: false, conflicts: [] };
  }
  return { draft: { ...fresh, form, lists }, restored: true, conflicts };
}

/** この端末の下書きを全部消す（別の人がログインしたとき） */
export function clearDrafts() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith("osusume:draft:") || key === UNFINISHED) localStorage.removeItem(key);
  } catch {
    // localStorage が使えない環境には、下書きも無い
  }
}

// ---------- 場所は作れたが、写真が送れていない入力 ----------
// 「＋」は必ず新しい場所から始める。こちらは、聞いてから続ける・捨てる

const UNFINISHED = "osusume:unfinished";

export interface Unfinished {
  placeId: string;
  name: string;
  at: string;
}

export const listUnfinished = (): Unfinished[] => store.get<Unfinished[]>(UNFINISHED) ?? [];

export function markUnfinished(entry: Unfinished) {
  store.set(UNFINISHED, [entry, ...listUnfinished().filter((u) => u.placeId !== entry.placeId)]);
}

/** 印と、その場所の下書きを消す。場所そのものは消さない */
export function clearUnfinished(placeId: string) {
  const rest = listUnfinished().filter((u) => u.placeId !== placeId);
  if (rest.length > 0) store.set(UNFINISHED, rest);
  else store.remove(UNFINISHED);
  store.remove(`osusume:draft:edit:${placeId}`);
}
