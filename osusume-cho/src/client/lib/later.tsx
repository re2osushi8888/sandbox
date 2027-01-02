import { type ComponentType, lazy, useState } from "react";

/**
 * あとから読む部品。preload で読み終わっていれば、待たずにそのまま描く。
 * React.lazy だけだと、読み込み済みでも最初の1回は画面が一瞬空き、iPhone では指の操作から外れてキーボードが出ない
 */
export function later<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | null = null;
  const get = () => load().then((component) => (loaded = component));
  const Lazy = lazy(() => get().then((component) => ({ default: component })));
  function Later(props: P) {
    // 出している途中で読み終わっても、部品は替えない（替えると state が消える）
    const [Chosen] = useState(() => (loaded ?? Lazy) as ComponentType<P>);
    return <Chosen {...props} />;
  }
  /** 先に読んでおく。失敗しても、開くときに改めて分かる */
  Later.preload = () => void get().catch(() => undefined);
  return Later;
}

/** 手が空いたら呼ぶ。遅くても timeout ミリ秒後には呼ぶ。返り値で取り消せる */
export function whenIdle(run: () => void, timeout: number): () => void {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(run, { timeout });
    return () => cancelIdleCallback(id);
  }
  // iPhone の Safari には requestIdleCallback が無い
  const id = window.setTimeout(run, Math.min(timeout, 300));
  return () => clearTimeout(id);
}
