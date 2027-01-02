import { t } from "../i18n";
import { type AnyPlace, type Filter, prefLabel, prefOf } from "./filter";

// 一覧の上の「場所」「ラベル」のボタンに出すもの

/** 選んだものを短く。「渋谷」「渋谷ほか1」。何も選んでいなければ null */
const picked = (names: string[]): string | null => (names.length > 1 ? t.sheet.andMore(names[0]!, names.length - 1) : (names[0] ?? null));

/** エリアを選んでいれば、エリアのほうが詳しいので県は言わない */
export const placeSummary = (f: Filter): string | null => (f.area.length > 0 ? picked(f.area) : f.pref === "" ? null : prefLabel(f.pref));

export const labelSummary = (f: Filter): string | null => picked([...f.genre, ...f.scene]);

/** 県もエリアも1つだけなら、場所で選ぶものが無い */
export const hasPlaceChoice = (places: AnyPlace[]): boolean =>
  new Set(places.map(prefOf)).size > 1 || new Set(places.flatMap((p) => (p.area ? [p.area] : []))).size > 1;

export const hasLabels = (places: AnyPlace[]): boolean => places.some((p) => p.tags.genre.length > 0 || p.tags.scene.length > 0);

if (import.meta.vitest) {
  const { expect, it } = import.meta.vitest;
  const none: Filter = { q: "", pref: "", area: [], genre: [], scene: [] };
  const place = (pref: string | null, area: string | null, genre: string[] = [], scene: string[] = []) => ({ pref, area, tags: { genre, scene } }) as unknown as AnyPlace;

  it("names the areas over the prefecture, and counts the rest", () => {
    expect(placeSummary(none)).toBeNull();
    expect(placeSummary({ ...none, pref: "東京都" })).toBe("東京");
    expect(placeSummary({ ...none, pref: "東京都", area: ["渋谷"] })).toBe("渋谷");
    expect(placeSummary({ ...none, area: ["渋谷", "浅草", "新宿"] })).toBe("渋谷ほか2");
  });

  it("names the first label, genres before scenes", () => {
    expect(labelSummary(none)).toBeNull();
    expect(labelSummary({ ...none, scene: ["デート"] })).toBe("デート");
    expect(labelSummary({ ...none, genre: ["カフェ"], scene: ["デート", "朝"] })).toBe("カフェほか2");
  });

  it("offers a button only when there is something to choose between", () => {
    expect(hasPlaceChoice([place("東京都", "渋谷"), place("東京都", "渋谷")])).toBe(false);
    expect(hasPlaceChoice([place("東京都", "渋谷"), place("東京都", null)])).toBe(false);
    expect(hasPlaceChoice([place("東京都", "渋谷"), place("東京都", "浅草")])).toBe(true);
    expect(hasPlaceChoice([place("東京都", null), place(null, null)])).toBe(true);
    expect(hasLabels([place("東京都", "渋谷")])).toBe(false);
    expect(hasLabels([place("東京都", "渋谷", [], ["朝"])])).toBe(true);
  });
}
