import { useLayoutEffect, useRef } from "react";

/**
 * 最新の値を ref に持つ。イベントや setTimeout など、あとから呼ばれる関数が「そのときの最新」を読みたいときに使う。
 * 描画の最中に ref へ書くと、描画をやり直したときに値がずれる（React Compiler も許さない）ので、描画のあと（layout effect）に書く。
 * 読むのは、イベント・タイマー・effect の中だけ。描画の最中には読まない
 */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
