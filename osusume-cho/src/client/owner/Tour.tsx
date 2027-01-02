import { useLayoutEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { useLatest } from "../lib/latest";
import "./Tour.css";

// はじめて開いたときの案内。本物の画面の上で、3つの物を順に指す。長い案内は飛ばされるので、増やさない

/** 指す物は data-tour で印を付けてある（BottomSheet.tsx と TabBar.tsx） */
const STEPS = ["list", "add", "friends"] as const;
const CARD_MAX = 340;
const EDGE = 12;
const PAD = 4;

interface Spot {
  hole: { left: number; top: number; width: number; height: number };
  card: { left: number; width: number; top?: number; bottom?: number };
  arrow: number;
  above: boolean;
}

function spotOf(target: Element): Spot {
  const box = target.getBoundingClientRect();
  const screen = document.documentElement;
  const width = Math.min(CARD_MAX, screen.clientWidth - EDGE * 2);
  const centre = box.left + box.width / 2;
  const left = Math.min(Math.max(EDGE, centre - width / 2), screen.clientWidth - EDGE - width);
  const above = box.top > screen.clientHeight / 2 - 80;
  const gap = PAD + 12;
  return {
    hole: { left: box.left - PAD, top: box.top - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 },
    card: above ? { left, width, bottom: screen.clientHeight - box.top + gap } : { left, width, top: box.bottom + gap },
    arrow: Math.min(Math.max(20, centre - left), width - 20),
    above,
  };
}

export interface TourProps {
  onShown: () => void;
  onClose: () => void;
}

export default function Tour({ onShown, onClose }: TourProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [step, setStep] = useState(0);
  const [spot, setSpot] = useState<Spot | null>(null);
  const shown = useLatest(onShown);
  const name = STEPS[step]!;

  // showModal で、背面は触れず読み上げもされない。閉じると、フォーカスは元の所へ戻る。
  // 戻すには DOM から外れる前に閉じる必要があるので、layout effect にする
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    next.current?.focus();
    shown.current();
    return () => element.close();
  }, [shown]);

  useLayoutEffect(() => {
    const measure = () => {
      const target = document.querySelector(`[data-tour="${name}"]`);
      setSpot(target ? spotOf(target) : null);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [name]);

  const last = step === STEPS.length - 1;

  return (
    <dialog
      ref={dialog}
      className="tour"
      aria-labelledby="tour-title"
      aria-describedby="tour-text"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // 開発中は effect が2回走り、閉じた直後にまた開く。開いたままなら、閉じたことにしない
      onClose={() => !dialog.current?.open && onClose()}
    >
      {spot && <div className="tour-hole" style={spot.hole} aria-hidden="true" />}
      <div className="tour-card" style={spot ? spot.card : { left: EDGE, right: EDGE, top: "30%" }}>
        {spot && <span className={`tour-arrow ${spot.above ? "is-down" : "is-up"}`} style={{ left: spot.arrow }} aria-hidden="true" />}
        <div className="tour-head">
          <h2 id="tour-title" className="tour-title">
            {t.tour.title}
          </h2>
          <span className="tour-count" aria-hidden="true">
            {step + 1}/{STEPS.length}
          </span>
        </div>
        <div aria-live="polite" aria-atomic="true">
          <span className="visually-hidden">{t.tour.progress(step + 1, STEPS.length)}</span>
          <p id="tour-text" className="tour-text">
            {t.tour[name]}
          </p>
        </div>
        <div className="tour-actions">
          <button type="button" className="btn btn-plain" onClick={onClose}>
            {t.tour.skip}
          </button>
          <button ref={next} type="button" className="btn btn-primary" onClick={() => (last ? onClose() : setStep(step + 1))}>
            {last ? t.tour.done : t.tour.next}
          </button>
        </div>
      </div>
    </dialog>
  );
}
