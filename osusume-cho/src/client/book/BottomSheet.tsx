import { type PointerEvent, type ReactNode, type Ref, useRef } from "react";
import { t } from "../i18n";
import { chooseSnap, nextSnap, PEEK_PX, type Snap, snapHeights } from "../lib/sheet";

/** これより動かしたら、押したのではなく引いたとみなす */
const DRAG_PX = 6;

interface Drag {
  id: number;
  startY: number;
  start: number;
  sheet: number;
  lastY: number;
  lastT: number;
  velocity: number;
  moved: boolean;
}

interface Props {
  snap: Snap;
  onSnap: (snap: Snap) => void;
  /** つまみの下の、いつも見える段（チップ） */
  head?: ReactNode;
  listRef: Ref<HTMLDivElement>;
  children: ReactNode;
}

/** 地図の上に出したままにする一覧。引くのは見出し（つまみ）だけで、一覧は中で普通にスクロールする */
export function BottomSheet({ snap, onSnap, head, listRef, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const dragged = useRef(false);

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    dragged.current = false;
    const el = ref.current;
    if (!el || e.button !== 0) return;
    const start = el.parentElement!.getBoundingClientRect().bottom - el.getBoundingClientRect().top;
    drag.current = { id: e.pointerId, startY: e.clientY, start, sheet: el.offsetHeight, lastY: e.clientY, lastT: e.timeStamp, velocity: 0, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const visibleAt = (d: Drag, y: number) => Math.min(d.sheet, Math.max(PEEK_PX, d.start + d.startY - y));

  const move = (e: PointerEvent) => {
    const d = drag.current;
    const el = ref.current;
    if (!d || !el || e.pointerId !== d.id) return;
    if (!d.moved && Math.abs(e.clientY - d.startY) < DRAG_PX) return;
    d.moved = true;
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.velocity = (d.lastY - e.clientY) / dt;
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    el.style.transition = "none";
    el.style.transform = `translateY(${d.sheet - visibleAt(d, e.clientY)}px)`;
  };

  const up = (e: PointerEvent) => {
    const d = drag.current;
    const el = ref.current;
    if (!d || !el || e.pointerId !== d.id) return;
    drag.current = null;
    el.style.transition = "";
    el.style.transform = "";
    if (!d.moved) return;
    dragged.current = true;
    // 指を止めてから離したときは、弾いたことにしない
    const velocity = e.timeStamp - d.lastT > 100 ? 0 : d.velocity;
    onSnap(chooseSnap(visibleAt(d, e.clientY), e.type === "pointercancel" ? 0 : velocity, snapHeights(d.sheet)));
  };

  return (
    <div ref={ref} className="msheet">
      <button
        type="button"
        className="msheet-handle"
        data-tour="list"
        aria-expanded={snap !== "peek"}
        aria-label={t.sheet.resize(t.sheet[snap])}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onClick={(e) => {
          // 引いたあとに出る click は捨てる。キーボード（detail が 0）はいつも効く
          if (!dragged.current || e.detail === 0) onSnap(nextSnap(snap));
          dragged.current = false;
        }}
      >
        <span className="msheet-grip" />
      </button>
      <div className="msheet-gap" />
      {head}
      <div ref={listRef} className="msheet-list">
        {children}
      </div>
    </div>
  );
}
