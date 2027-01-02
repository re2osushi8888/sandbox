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
    expect(browser.state()).toEqual({ pushed: true, guard: 1 });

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

// リストの編集の上に「場所を追加」を重ねるように、入力中の画面が2枚になる
describe("見張りのある画面の上に、画面を重ねる", () => {
  /** 下の画面に見張りを立て、その上に画面を1枚開く */
  async function stacked() {
    const browser = fakeBrowser();
    const nav = await import("./nav");
    browser.deliver();
    const asked = { below: 0, above: 0 };
    nav.armLeaveGuard(() => asked.below++);
    history.pushState({ pushed: true }, "");
    const press = () => {
      history.back();
      browser.deliver();
    };
    return { browser, nav, asked, press };
  }

  it("上の画面を戻るで閉じても、下の画面は聞かない。そのあとの戻るは、下の画面が聞く", async () => {
    const { asked, press } = await stacked();
    press();
    expect(asked).toEqual({ below: 0, above: 0 });
    press();
    expect(asked).toEqual({ below: 1, above: 0 });
  });

  it("上の画面に入力があれば、戻るは上の画面だけが聞く", async () => {
    const { nav, asked, press } = await stacked();
    nav.armLeaveGuard(() => asked.above++);
    press();
    press();
    expect(asked).toEqual({ below: 0, above: 2 });
  });

  it("上の画面を閉じるときに外すのは、自分の見張りだけ", async () => {
    const { browser, nav, asked, press } = await stacked();
    // 上の画面に入力が無ければ、外すものは無い（下の画面の見張りを外さない）
    nav.releaseLeaveGuard();
    browser.deliver();
    expect(browser.state()).toEqual({ pushed: true });
    press();
    press();
    expect(asked.below).toBe(1);
  });
});
