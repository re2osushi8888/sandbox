import { useState, useSyncExternalStore } from "react";
import { store } from "../lib/device";
import { ja, type Messages } from "./ja";

export type Lang = "ja" | "en";

const KEY = "osusume:lang";

/**
 * いまの言語の文言。切り替わると中身ごと入れ替わり、いちばん上（main.tsx）から描き直す。
 * 描画か、イベントの中で `t.close` のように読む。ファイルの最上位の定数に入れると、入れ替わらない（lint が断る）
 */
export let t: Messages = ja;
let lang: Lang = "ja";

export const currentLang = (): Lang => lang;

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useLang = (): Lang => useSyncExternalStore(subscribe, currentLang);

/** 押して選んだ言語。まだ選んでいなければ、ブラウザの言語（日本語のほかは英語） */
export function firstLang(): Lang {
  const chosen = store.get<unknown>(KEY);
  if (chosen === "ja" || chosen === "en") return chosen;
  return /^ja\b/i.test(navigator.language) ? "ja" : "en";
}

/** 文言を読み込んでから、いっぺんに替える。読み込めなければ失敗し、いまの言語のまま */
export async function applyLang(next: Lang): Promise<void> {
  const messages = next === "ja" ? ja : (await import("./en")).en;
  t = messages;
  lang = next;
  document.documentElement.lang = next;
  document.title = t.appName;
  // ホーム画面に置くときの名前
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute("content", t.appName);
  for (const l of listeners) l();
}

/** ボタンで選んだとき。この端末では、次からもこの言語で開く */
export async function chooseLang(next: Lang): Promise<void> {
  await applyLang(next);
  store.set(KEY, next);
}

/** 画面に残す失敗の文。言語を替えたら消す（サーバーの文は、頼んだときの言語でしか届かない） */
export function useErrorText(): [string, (text: string) => void] {
  const now = useLang();
  const [shown, setShown] = useState({ text: "", lang: now });
  return [shown.lang === now ? shown.text : "", (text) => setShown({ text, lang: currentLang() })];
}
