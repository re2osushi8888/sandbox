import { useEffect, useEffectEvent, useMemo, useSyncExternalStore } from "react";
import { useLatest } from "./latest";

// 小さな URL 状態。絞り込み・表示・開いている画面はすべて URL に入れ、リロードと戻るで壊れないようにする

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
/** もどった先にも持っていく値 */
let carried: ParamChanges | null = null;
window.addEventListener("popstate", () => {
  // 描き直す前に書き換える（古い値で地図が一度動かないように）
  if (carried) history.replaceState(history.state, "", withChanges(carried));
  carried = null;
  emit();
});

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const usePath = () => useSyncExternalStore(subscribe, () => location.pathname);
const useSearch = () => useSyncExternalStore(subscribe, () => location.search);
/** アプリの中から来たか（「もどる」で戻る先があるか） */
export const useCanGoBack = () => useSyncExternalStore(subscribe, () => Boolean((history.state as { pushed?: boolean } | null)?.pushed));
export function useParams(): URLSearchParams {
  const search = useSearch();
  return useMemo(() => new URLSearchParams(search), [search]);
}

export function navigate(to: string, { replace = false }: { replace?: boolean } = {}) {
  if (replace) history.replaceState(history.state, "", to);
  else history.pushState({ pushed: true }, "", to);
  emit();
}

export type ParamChanges = Record<string, string | string[] | null | undefined>;

function withChanges(changes: ParamChanges): string {
  const params = new URLSearchParams(location.search);
  for (const [key, value] of Object.entries(changes)) {
    params.delete(key);
    for (const v of Array.isArray(value) ? value : value ? [value] : []) params.append(key, v);
  }
  const query = params.toString();
  // # の後ろ（リストのリンクに付いた招待）は、画面を開け閉めしても残す
  return location.pathname + (query ? `?${query}` : "") + (location.hash ?? "");
}

/** アプリの外（Google のログインなど）へ画面ごと移る */
export const leaveApp = (url: string) => location.assign(url);
/** 絞り込みなど。履歴は増やさない */
export const setParams = (changes: ParamChanges) => navigate(withChanges(changes), { replace: true });
/** 詳細やフォームを開く。戻るで閉じられるよう履歴を1つ積む */
export const openParams = (changes: ParamChanges) => navigate(withChanges(changes));
/** 閉じる。自分で積んだ履歴なら戻る。直接開いた URL なら置き換える */
export function closeParams(changes: ParamChanges) {
  if ((history.state as { pushed?: boolean } | null)?.pushed) history.back();
  else navigate(withChanges(changes), { replace: true });
}

/** 開いている画面で setParams した値は、もどって閉じても残す（絞り込みのシート）。返す関数で取り消す */
export function carryOnBack(changes: ParamChanges): () => void {
  carried = changes;
  return () => {
    carried = null;
  };
}

/** 「もどる」。自分で積んだ履歴なら戻り、直接開いた URL なら fallback へ置き換える */
export function goBack(fallback = "/") {
  if ((history.state as { pushed?: boolean } | null)?.pushed) history.back();
  else navigate(fallback, { replace: true });
}

/** 開いているものが無くなった URL を閉じる。上に別の画面（f / le / la）が開いている間は待つ */
export function useCloseStale(stale: boolean, changes: ParamChanges) {
  const params = useParams();
  const waiting = params.has("f") || params.has("le") || (params.has("la") && !("la" in changes));
  // changes は毎回新しい物になるが、中身は変わらない。変わったからといって待ち時間を測り直さない
  const closeNow = useEffectEvent(() => closeParams(changes));
  useEffect(() => {
    if (!stale || waiting) return;
    // 開発時の StrictMode は効果を2回動かす。2回戻らないよう、片付けで取り消せるようにする
    const id = window.setTimeout(() => closeNow(), 0);
    return () => clearTimeout(id);
  }, [stale, waiting, params]);
}

/** 画面内だけの重ね表示（全画面の写真など）を、戻るで閉じられるようにする */
export function useBackToClose(open: boolean, close: () => void) {
  // close は毎回変わりうるが、開いている間の登録は1回でよい
  const closeNow = useEffectEvent(close);
  useEffect(() => {
    if (!open) return;
    history.pushState({ pushed: true, overlay: true }, "");
    let popped = false;
    const onPop = () => {
      popped = true;
      closeNow();
    };
    window.addEventListener("popstate", onPop, { once: true });
    return () => {
      window.removeEventListener("popstate", onPop);
      // ボタンで閉じたときは、積んだ履歴を戻す
      if (!popped && (history.state as { overlay?: boolean } | null)?.overlay) history.back();
    };
  }, [open]);
}

// ---------- 入力中に「戻る」で消さない ----------
// 履歴に見張り（同じ URL の 1 件）を積んでおく。戻るで消えるのは見張りだけなので、画面は残り、
// 戻るが押されたことだけ分かる（すぐ積み直す）。見張りは入力中の間だけ。
// 画面を閉じるときは、先に外す（releaseLeaveGuard）。これをしないと、閉じる 1 回の戻るが見張りに当たって閉じない
// 入力中の画面の上に、入力する画面がもう1枚重なる（リストの編集 → 場所の追加）ので、見張りは画面ごとに1件で、番号を持つ

let depth = 0; // 積んだ見張りの数
let ignorePops = 0;
const guards: (() => void)[] = []; // 見張りを使っている画面の attempt。後ろが上の画面
const guardHere = () => (history.state as { guard?: number } | null)?.guard;

// 入力中にリロードすると、積んだ見張りの履歴（同じ URL）だけが残り、見張り自体は消える。その残りに居るときは、
// 1 つ戻って本来の履歴に着く。これをしないと、閉じる・戻るを 1 回では終えられない。
// この戻るは、あとで popstate になって届く。届く前に見張りを積むと、それを「戻るが押された」と読んでしまうので、届くまで待つ
let settling = Boolean(guardHere());
if (settling) history.back();

function arm() {
  if (settling) return;
  while (depth < guards.length) history.pushState({ ...(history.state as object | null), guard: ++depth }, "");
}

window.addEventListener("popstate", () => {
  if (settling) {
    settling = false;
    arm();
    return;
  }
  if (ignorePops > 0) {
    ignorePops--;
    return;
  }
  // いちばん上の見張りに着いたのなら、消えたのはその上に開いた画面。聞かない
  if (depth === 0 || guardHere() === depth) return;
  // 聞いている間にもう一度戻っても消えないよう、先に積み直す
  depth--;
  arm();
  guards.at(-1)?.();
});

/** いちばん上の見張りを外す（積んだ履歴を 1 つ戻す）。いま見張りの上に居なければ何もしない */
export function releaseLeaveGuard() {
  if (depth === 0 || guardHere() !== depth) return;
  depth--;
  ignorePops++;
  history.back();
}

/** 見張りを立てる。返す関数は、使い終わりを知らせる */
export function armLeaveGuard(attempt: () => void): () => void {
  guards.push(attempt);
  arm();
  return () => {
    guards.splice(guards.indexOf(attempt), 1);
    // 開発時の StrictMode は、外してすぐ付け直す。少し待って、まだ余っているときだけ外す
    setTimeout(() => {
      if (depth > guards.length) releaseLeaveGuard();
    }, 0);
  };
}

/** active の間、戻るを止めて attempt を呼ぶ。ブラウザを閉じる・更新するときも確かめる（対応している環境だけ） */
export function useLeaveGuard(active: boolean, attempt: () => void) {
  const latest = useLatest(attempt);
  useEffect(() => {
    if (!active) return;
    const disarm = armLeaveGuard(() => latest.current());
    const beforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      disarm();
    };
  }, [active, latest]);
}
