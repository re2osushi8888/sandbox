import { afterEach, describe, expect, it, vi } from "vitest";

// 入力中にリロードすると、見張りの履歴に居る状態で読み込まれる。ブラウザの戻るは、あとから popstate で届く
function fakeBrowser() {
  const listeners = new Set<() => void>();
  const stack: unknown[] = [{ pushed: true }, { pushed: true, guard: true }];
  let at = 1;
  const pending: number[] = [];
  const history = {
    get state() {
      return stack[at];
    },
    pushState(state: unknown) {
      stack.splice(++at, Infinity, state);
    },
    replaceState(state: unknown) {
      stack[at] = state;
    },
    back() {
      pending.push(-1);
    },
  };
  vi.stubGlobal("history", history);
  vi.stubGlobal("window", { addEventListener: (type: string, l: () => void) => type === "popstate" && listeners.add(l), removeEventListener: () => {} });
  return {
    /** 待っている戻るを届ける */
    deliver() {
      while (pending.length > 0) {
        at = Math.max(0, at + pending.shift()!);
        listeners.forEach((l) => l());
      }
    },
    state: () => stack[at],
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("リロードで残った見張り", () => {
  it("戻り終わる前に見張りを立てても、自分では聞かない。戻るを押せば1回だけ聞く", async () => {
    const browser = fakeBrowser();
    const nav = await import("./nav");
    let asked = 0;
    nav.armLeaveGuard(() => asked++);
    browser.deliver();
    expect(asked).toBe(0);
    expect(browser.state()).toEqual({ pushed: true, guard: true });

    history.back();
    browser.deliver();
    expect(asked).toBe(1);
  });

  it("閉じるときは、見張りを外す1回の戻るで元の場所に着く", async () => {
    const browser = fakeBrowser();
    const nav = await import("./nav");
    nav.armLeaveGuard(() => {});
    browser.deliver();
    nav.releaseLeaveGuard();
    browser.deliver();
    expect(browser.state()).toEqual({ pushed: true });
  });
});
