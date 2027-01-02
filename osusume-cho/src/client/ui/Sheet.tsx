import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLatest } from "../lib/latest";

// 下から出る画面。閉じる方法は ×・背景・下へのスワイプ・Esc・戻るボタン（戻るは呼び出し側が URL で扱う）

const CloseContext = createContext<() => void>(() => {});
export const useSheetClose = () => useContext(CloseContext);

const EXIT_MS = 200;
const stack: HTMLElement[] = [];

/** いちばん上のシート以外は触れないようにする（フォーカスも読み上げも） */
function syncInert() {
  const root = document.getElementById("root");
  if (root) root.inert = stack.length > 0;
  stack.forEach((el, i) => (el.inert = i !== stack.length - 1));
  if (stack.length) document.documentElement.dataset.overlay = String(stack.length);
  else delete document.documentElement.dataset.overlay;
}

/** 全面の入力画面で、Esc を「閉じる前に聞く」に変える。確認のシートなどが重なっているときは、そちらに任せる */
export function useEscape(onEscape: () => void, enabled = true) {
  const latest = useLatest(onEscape);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !stack.at(-1)?.classList.contains("sheet-full")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      latest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [latest, enabled]);
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

interface SheetProps {
  label: string;
  onClose: () => void;
  children: ReactNode;
  /** "sheet" は角丸の大きなシート、"action" は下に出る小さな選択肢、"full" は全面 */
  variant?: "sheet" | "action" | "full";
  /** スワイプで閉じられる。入力の多い全面の画面では切る */
  swipeToClose?: boolean;
  className?: string;
}

export function Sheet({ label, onClose, children, variant = "sheet", swipeToClose = variant !== "full", className = "" }: SheetProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const onCloseRef = useLatest(onClose);
  const closingRef = useRef(false);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => onCloseRef.current(), reduce ? 0 : EXIT_MS);
  }, [onCloseRef]);

  // フォーカスの出入りと、背面を触れなくする処理
  useEffect(() => {
    const root = rootRef.current!;
    const previous = document.activeElement as HTMLElement | null;
    stack.push(root);
    syncInert();
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      stack.splice(stack.indexOf(root), 1);
      syncInert();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== rootRef.current) return;
      if (e.key === "Escape") {
        e.preventDefault();
        requestClose();
      } else if (e.key === "Tab" && panelRef.current) {
        const items = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
        if (items.length === 0) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === panelRef.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [requestClose]);

  // 下へのスワイプ。中身が一番上にあるときだけ、シートごと引き下げる
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || !swipeToClose) return;
    let startY = 0;
    let startX = 0;
    let startT = 0;
    let dragging = false;
    let atTop = true;
    let tracking = false;

    const scrollParent = (el: EventTarget | null): HTMLElement | null => {
      let node = el instanceof HTMLElement ? el : null;
      while (node && node !== panel) {
        if (node.scrollHeight > node.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node;
        node = node.parentElement;
      }
      return null;
    };

    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t || e.touches.length > 1) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      // 横にスクロールする写真の列や入力欄の上では始めない
      tracking = !target?.closest("[data-no-swipe],input,textarea,select");
      // 引き下げが始まるのは、指を置いた時点で中身が一番上にあったときだけ（途中でスクロールが上端に着いても始めない）
      const scroller = scrollParent(e.target);
      atTop = !scroller || scroller.scrollTop <= 0;
      startY = t.clientY;
      startX = t.clientX;
      startT = e.timeStamp;
      dragging = false;
    };
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t || !tracking) return;
      const dy = t.clientY - startY;
      const dx = t.clientX - startX;
      if (!dragging) {
        if (dy > 8 && dy > Math.abs(dx) * 1.2 && atTop) {
          dragging = true;
          panel.style.transition = "none";
        } else return;
      }
      if (e.cancelable) e.preventDefault();
      panel.style.transform = `translateY(${Math.max(0, dy)}px)`;
    };
    const onEnd = (e: TouchEvent) => {
      if (!dragging) return;
      dragging = false;
      const t = e.changedTouches[0];
      const dy = t ? t.clientY - startY : 0;
      const velocity = dy / Math.max(1, e.timeStamp - startT);
      panel.style.transition = "";
      if (dy > 120 || velocity > 0.6) {
        panel.style.transform = "";
        requestClose();
      } else panel.style.transform = "";
    };
    panel.addEventListener("touchstart", onStart, { passive: true });
    panel.addEventListener("touchmove", onMove, { passive: false });
    panel.addEventListener("touchend", onEnd, { passive: true });
    panel.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      panel.removeEventListener("touchstart", onStart);
      panel.removeEventListener("touchmove", onMove);
      panel.removeEventListener("touchend", onEnd);
      panel.removeEventListener("touchcancel", onEnd);
    };
  }, [swipeToClose, requestClose]);

  return createPortal(
    <CloseContext.Provider value={requestClose}>
      <div ref={rootRef} className={`sheet-root sheet-${variant} ${closing ? "is-closing" : ""}`}>
        <div className="sheet-backdrop" onClick={variant === "full" ? undefined : requestClose} aria-hidden="true" />
        <div ref={panelRef} className={`sheet ${className}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
          {swipeToClose && variant === "sheet" && <div className="sheet-grab" aria-hidden="true" />}
          {children}
        </div>
      </div>
    </CloseContext.Provider>,
    document.body,
  );
}
