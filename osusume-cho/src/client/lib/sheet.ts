// 下の一覧（地図の上に出るシート）の高さ。3段のどれかで止まる

export type Snap = "peek" | "half" | "full";
export const PEEK_PX = 96;
/** この速さ（px/ms）より速く弾いたら、近い段ではなく、弾いた向きの次の段へ */
const FLING = 0.5;
const ORDER: readonly Snap[] = ["peek", "half", "full"];

export const snapHeights = (sheet: number): Record<Snap, number> => ({ peek: PEEK_PX, half: sheet / 2, full: sheet });

export const snapFromParam = (value: string | null): Snap => (value === "peek" || value === "full" ? value : "half");
export const snapToParam = (snap: Snap): string | null => (snap === "half" ? null : snap);

/** つまみを押すたびに、peek → half → full → peek。引かなくても、どの高さにもできる */
export const nextSnap = (snap: Snap): Snap => ORDER[(ORDER.indexOf(snap) + 1) % ORDER.length]!;

/** 指を離したときに止まる段。visible は見えている高さ、velocity は上向きが正 */
export function chooseSnap(visible: number, velocity: number, heights: Record<Snap, number>): Snap {
  if (velocity > FLING) return ORDER.find((s) => heights[s] > visible) ?? "full";
  if (velocity < -FLING) return ORDER.toReversed().find((s) => heights[s] < visible) ?? "peek";
  return ORDER.reduce((best, s) => (Math.abs(heights[s] - visible) < Math.abs(heights[best] - visible) ? s : best));
}

if (import.meta.vitest) {
  const { describe, expect, it } = import.meta.vitest;
  const heights = snapHeights(700);

  describe("sheet height", () => {
    it("stops at the nearest height when released slowly", () => {
      expect([120, 300, 500, 600].map((v) => chooseSnap(v, 0, heights))).toEqual(["peek", "half", "half", "full"]);
    });

    it("goes to the next height in the direction of a flick", () => {
      expect(chooseSnap(370, 1, heights)).toBe("full");
      expect(chooseSnap(340, -1, heights)).toBe("peek");
      expect(chooseSnap(700, 1, heights)).toBe("full");
      expect(chooseSnap(96, -1, heights)).toBe("peek");
    });

    it("reaches every height by tapping", () => {
      expect([nextSnap("peek"), nextSnap("half"), nextSnap("full")]).toEqual(["half", "full", "peek"]);
    });

    it("keeps half out of the URL and reads unknown values as half", () => {
      expect([snapToParam("half"), snapToParam("full")]).toEqual([null, "full"]);
      expect([snapFromParam(null), snapFromParam("peek"), snapFromParam("x")]).toEqual(["half", "peek", "half"]);
    });
  });
}
