import { describe, expect, it } from "vitest";
import { PREFECTURES } from "../../shared/region";
import { tagEmoji } from "../lib/catalog";
import { NO_PREF } from "../lib/filter";
import { en } from "./en";

/** 辞書の文を全部集める。関数には、見本の値を渡す */
function textsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") return [value("A", 2), value(1, 2, true), value(["A"], "B")].flatMap((v) => (typeof v === "string" ? [v] : []));
  return Object.values(value as object).flatMap((v) => {
    try {
      return textsOf(v);
    } catch {
      return []; // 見本の値の型が合わない関数
    }
  });
}

describe("英語の辞書", () => {
  it("has a name for every prefecture, and for places without one", () => {
    for (const pref of [...PREFECTURES, NO_PREF]) expect(en.prefecture(pref)).toMatch(/^[A-Z][a-z]+$/);
    expect(new Set(PREFECTURES.map((p) => en.prefecture(p))).size).toBe(47);
  });

  it("leaves no Japanese except on the button back to Japanese", () => {
    const { lang: _, ...rest } = en;
    expect(textsOf(rest).filter((s) => /[぀-ヿ㐀-鿿、。「」]/.test(s))).toEqual([]);
    expect(textsOf(rest).length).toBeGreaterThan(250);
  });

  it("uses the singular only for one", () => {
    expect([en.places(0), en.places(1), en.places(2)]).toEqual(["0 places", "1 place", "2 places"]);
    expect(en.questions.daysLeft(1)).toBe("1 day left");
    expect(en.month(2026, 5)).toBe("May 2026");
  });

  it("suggests tags that can be saved (20 characters) and have an emoji", () => {
    for (const [kind, names] of [["genre", en.genreSuggestions], ["scene", en.sceneSuggestions]] as const)
      for (const name of names) {
        expect(name.length).toBeLessThanOrEqual(20);
        expect(tagEmoji(kind, name), name).toBeDefined();
      }
  });
});
