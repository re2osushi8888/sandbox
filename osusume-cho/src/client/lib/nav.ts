import { useEffect, useEffectEvent, useMemo, useSyncExternalStore } from "react";
import { useLatest } from "./latest";

// 小さな URL 状態。絞り込み・表示・開いている画面はすべて URL に入れ、リロードと戻るで壊れないようにする

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
window.addEventListener("popstate", emit);

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const usePath = () => useSyncExternalStore(subscribe, () => location.pathname);
const useSearch = () => useSyncExternalStore(subscribe, () => location.search);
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
  return location.pathname + (query ? `?${query}` : "");
}

/** 絞り込みなど。履歴は増やさない */
export const setParams = (changes: ParamChanges) => navigate(withChanges(changes), { replace: true });
/** 詳細やフォームを開く。戻るで閉じられるよう履歴を1つ積む */
export const openParams = (changes: ParamChanges) => navigate(withChanges(changes));
/** 閉じる。自分で積んだ履歴なら戻る。直接開いた URL なら置き換える */
export function closeParams(changes: ParamChanges) {
  if ((history.state as { pushed?: boolean } | null)?.pushed) history.back();
  else navigate(withChanges(changes), { replace: true });
}

/** 「もどる」。自分で積んだ履歴なら戻り、直接開いた URL なら fallback へ置き換える */
export function goBack(fallback = "/") {
  if ((history.state as { pushed?: boolean } | null)?.pushed) history.back();
  else navigate(fallback, { replace: true });
}

/** 開いているものが無くなった URL を閉じる。上に別の画面（f / le）が開いている間は待つ */
export function useCloseStale(stale: boolean, changes: ParamChanges) {
  const params = useParams();
  const waiting = params.has("f") || params.has("le");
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

let armed = false;
let ignorePops = 0;
let guardUsers = 0;
let onAttempt: (() => void) | null = null;

// 入力中にリロードすると、積んだ見張りの履歴（同じ URL）だけが残り、見張り自体は消える。その残りに居るときは、
// 1 つ戻って本来の履歴に着く。これをしないと、閉じる・戻るを 1 回では終えられない。
// この戻るは、あとで popstate になって届く。届く前に見張りを積むと、それを「戻るが押された」と読んでしまうので、届くまで待つ
let settling = Boolean((history.state as { guard?: boolean } | null)?.guard);
if (settling) history.back();

function arm() {
  if (armed || settling) return;
  history.pushState({ ...(history.state as object | null), guard: true }, "");
  armed = true;
}

window.addEventListener("popstate", () => {
  if (settling) {
    settling = false;
    if (guardUsers > 0) arm();
    return;
  }
  if (ignorePops > 0) {
    ignorePops--;
    return;
  }
  if (armed) {
    // 聞いている間にもう一度戻っても消えないよう、先に積み直す
    armed = false;
    arm();
    onAttempt?.();
  }
});

/** 見張りを外す（積んだ履歴を 1 つ戻す）。外れていれば何もしない */
export function releaseLeaveGuard() {
  if (!armed) return;
  armed = false;
  ignorePops++;
  history.back();
}

/** 見張りを立てる。返す関数は、使い終わりを知らせる */
export function armLeaveGuard(attempt: () => void): () => void {
  guardUsers++;
  onAttempt = attempt;
  arm();
  return () => {
    guardUsers--;
    // 開発時の StrictMode は、外してすぐ付け直す。少し待って、まだ誰も使っていないときだけ外す
    setTimeout(() => {
      if (guardUsers === 0) {
        releaseLeaveGuard();
        onAttempt = null;
      }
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
