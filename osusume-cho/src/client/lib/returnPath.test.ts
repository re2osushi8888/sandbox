import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearReturn, peekReturn, rememberReturn, safeReturnPath } from "./returnPath";

const PATH = `/l/${"a".repeat(32)}`;

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("ログインのあとに戻る先", () => {
  it("accepts only the shared-list route of this app", () => {
    expect(safeReturnPath(PATH)).toBe(PATH);
    for (const bad of [
      `https://evil.example${PATH}`, `//evil.example${PATH}`, `/\\evil.example`, "javascript:alert(1)", "/", "/?tab=friends", `/b/${"a".repeat(32)}`,
      "/l/short", `${PATH}/../..`, `${PATH}?next=https://evil.example`, `${PATH}#x`, ` ${PATH}`, `${PATH}\n`, `/l/%2F%2Fevil.example${"a".repeat(22)}`, null, 1,
    ]) {
      expect(safeReturnPath(bad), String(bad)).toBeNull();
    }
  });

  it("forgets after ten minutes, after clearing, and ignores a rewritten value", () => {
    rememberReturn(PATH, 0);
    expect(peekReturn(10 * 60 * 1000)).toBe(PATH);
    expect(peekReturn(10 * 60 * 1000 + 1)).toBeNull();
    clearReturn();
    expect(peekReturn(0)).toBeNull();
    localStorage.setItem("osusume:return", JSON.stringify({ path: "https://evil.example/", at: 0 }));
    expect(peekReturn(0)).toBeNull();
    localStorage.setItem("osusume:return", "{broken");
    expect(peekReturn(0)).toBeNull();
  });
});
