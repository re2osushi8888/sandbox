import { useIsRestoring } from "@tanstack/react-query";
import { useEffect } from "react";
import type { BookResponse } from "../../shared/types";

// 送られたリンク（/l/:token、/b/:token）の HTML には、最初の返事が入っている（src/worker/http/sharedPage.ts）。
// 使うのは、その HTML を開いたリンクの画面で1回だけ。あとは、いつもどおり取りに行く

// 開いたときの場所。最初に使うときに読むと、別の画面へ移ったあとの場所と取り違える
const openedPath = typeof location === "undefined" ? "" : location.pathname;

let first: { path: string; json: string } | null | undefined;

function read(): { path: string; json: string } | null {
  if (typeof document === "undefined") return null;
  const element = document.getElementById("first-data");
  element?.remove();
  return element?.textContent ? { path: openedPath, json: element.textContent } : null;
}

export function takeFirstBook(kind: "l" | "b", token: string): BookResponse | undefined {
  if (first === undefined) first = read();
  const match = first && /^\/(l|b)\/([^/]+)\/?$/.exec(first.path);
  if (!match || match[1] !== kind) return undefined;
  try {
    return decodeURIComponent(match[2]!) === token ? (JSON.parse(first!.json) as BookResponse) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 取得がつながったら忘れる。あとで同じリンクに戻ったときは、取り直す。useQuery より後で呼ぶ。
 * 読んだときや最初の描画で忘れないのは、端末の内容を戻している間は取得がつながらず、
 * gcTime が 0 のものは一度消えて作り直されるため
 */
export function useForgetFirstBook() {
  const restoring = useIsRestoring();
  useEffect(() => {
    if (!restoring) first = null;
  }, [restoring]);
}
