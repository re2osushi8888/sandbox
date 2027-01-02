import { beforeEach, describe, expect, it, vi } from "vitest";

// 端末とブラウザだけを偽物にする（Node には無い）
const saved = new Map<string, string>();
const page = { documentElement: { lang: "ja" }, title: "", querySelector: () => null };
const browserSpeaks = (language: string) => vi.stubGlobal("navigator", { language });

beforeEach(() => {
  saved.clear();
  vi.resetModules();
  vi.stubGlobal("document", page);
  vi.stubGlobal("localStorage", { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) });
});

describe("言語", () => {
  it("follows the browser until one is chosen: Japanese for ja, otherwise English", async () => {
    const { firstLang } = await import("./index");
    for (const [language, lang] of [["ja", "ja"], ["ja-JP", "ja"], ["en-US", "en"], ["fr", "en"], ["jav", "en"]] as const) {
      browserSpeaks(language);
      expect(firstLang()).toBe(lang);
    }
  });

  it("remembers the chosen language over the browser's", async () => {
    browserSpeaks("ja-JP");
    await (await import("./index")).chooseLang("en");
    vi.resetModules();
    expect((await import("./index")).firstLang()).toBe("en");
  });

  it("switches the texts, <html lang> and the title together, and does not remember the first one", async () => {
    browserSpeaks("en-US");
    const i18n = await import("./index");
    expect(i18n.t.close).toBe("閉じる");
    await i18n.applyLang("en");
    expect([i18n.t.close, i18n.currentLang(), page.documentElement.lang, page.title]).toEqual(["Close", "en", "en", "Osusume"]);
    await i18n.applyLang("ja");
    expect([i18n.t.close, page.documentElement.lang, page.title]).toEqual(["閉じる", "ja", "おすすめ帳"]);
    expect(saved.size).toBe(0);
  });
});
