// Google ログインは画面ごと移るので、戻り先を端末に覚えておく。
// URL には入れない（トークンがログや参照元に残らないように）。戻ってきたら、知っている形の行き先だけに移る

import { store } from "./device";

const KEY = "osusume:return";
/** Google で行って戻るまで（サーバーの Cookie と同じ10分） */
const LIFE_MS = 10 * 60 * 1000;
/** 戻ってよいのは、リストのリンクの画面だけ */
const ROUTE = /^\/l\/[A-Za-z0-9_-]{22,64}$/;

export const safeReturnPath = (raw: unknown): string | null => (typeof raw === "string" && ROUTE.test(raw) ? raw : null);

export function rememberReturn(path: string, now = Date.now()) {
  if (safeReturnPath(path)) store.set(KEY, { path, at: now });
}

export function peekReturn(now = Date.now()): string | null {
  const saved = store.get<{ path?: unknown; at?: unknown }>(KEY);
  return saved && typeof saved.at === "number" && now - saved.at <= LIFE_MS ? safeReturnPath(saved.path) : null;
}

export const clearReturn = () => store.remove(KEY);
