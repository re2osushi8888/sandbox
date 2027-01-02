import { QueryClient, QueryObserver, type QueryKey } from "@tanstack/react-query";
import { persistQueryClientSubscribe } from "@tanstack/react-query-persist-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createOwnerPersister, PERSIST_BUSTER, PERSIST_KEY, shouldDehydrateQuery } from "./persist";
import { friendBookOptions, friendsOptions, meOptions, ownerKeys, patchData, placesOptions, previewOptions, setOwnMe } from "./queries";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
/** 鍵ごとに型の違う取得を、同じ形で扱う */
interface Watched {
  subscribe: (listener: () => void) => () => void;
  refetch: () => Promise<unknown>;
  getCurrentResult: () => { data?: unknown };
}
type Watch = (c: QueryClient) => Watched;
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: "always" } } });

function persisted(c: QueryClient) {
  const data = new Map<string, string>();
  const persister = createOwnerPersister({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) });
  persistQueryClientSubscribe({ queryClient: c, persister, buster: PERSIST_BUSTER, dehydrateOptions: { shouldDehydrateQuery } });
  return () => data.get(PERSIST_KEY) ?? "";
}

afterEach(() => vi.unstubAllGlobals());

describe("サーバーが断った内容は、残さない", () => {
  const book = { ownerName: "HANA", places: [{ name: "HANA" }], lists: [] };

  it.each<[string, Watch, number, string]>([
    ["友達の帳面", (c) => new QueryObserver(c, friendBookOptions("tok")), 404, "not_found"],
    ["友達からの見え方", (c) => new QueryObserver(c, previewOptions), 403, "owner_only"],
    ["持ち主の場所", (c) => new QueryObserver(c, placesOptions("A")), 403, "owner_only"],
  ])("%s は、そのあと通信が切れても戻らない", async (_, watch, status, code) => {
    const c = client();
    const stored = persisted(c);
    vi.stubGlobal("fetch", async () => json(book));
    const o = watch(c);
    const off = o.subscribe(() => {});
    await o.refetch();
    expect(o.getCurrentResult().data).toBeDefined();

    vi.stubGlobal("fetch", async () => json({ error: code }, status));
    await o.refetch();
    expect(o.getCurrentResult().data).toBeUndefined();

    vi.stubGlobal("fetch", async () => {
      throw new TypeError("offline");
    });
    await o.refetch();
    await sleep(300);
    off();
    expect(o.getCurrentResult().data).toBeUndefined();
    expect(stored()).not.toContain("HANA");
  });

  it("持ち主でないと言われたら、me と一緒にほかの持ち主の内容も消す", async () => {
    const c = client();
    const stored = persisted(c);
    c.setQueryData(ownerKeys.me, { id: "A", email: "a@example.test" });
    c.setQueryData(ownerKeys.places("A"), [{ name: "secret" }]);
    vi.stubGlobal("fetch", async () => json({ error: "owner_only" }, 403));
    await c.fetchQuery({ ...meOptions, staleTime: 0 }).catch(() => undefined);
    await sleep(300);
    expect(c.getQueryData(ownerKeys.me)).toBeUndefined();
    expect(c.getQueryData(ownerKeys.places("A"))).toBeUndefined();
    expect(stored()).toBe("");
  });
});

describe("最初の読み込みの途中の保存", () => {
  it.each<[string, QueryKey, Watch, string]>([
    ["場所", ownerKeys.places("A"), (c) => new QueryObserver(c, placesOptions("A")), "places"],
    ["友達リンク", ownerKeys.friends("A"), (c) => new QueryObserver(c, friendsOptions("A")), "friends"],
  ])("%s は消えない（古い取得は捨てて、取り直す）", async (_, key, watch, field) => {
    const c = client();
    let server = [{ id: "old" }];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let calls = 0;
    vi.stubGlobal("fetch", async () => {
      const body = { [field]: server };
      if (++calls === 1) await gate;
      return json(body);
    });
    const o = watch(c);
    const off = o.subscribe(() => {});
    await sleep(10);
    server = [{ id: "new" }, ...server];
    await patchData<{ id: string }[]>(c, key, (l) => [{ id: "new" }, ...l]);
    release();
    await sleep(50);
    off();
    expect(o.getCurrentResult().data).toEqual([{ id: "new" }, { id: "old" }]);
  });
});

describe("自分の情報の書き換え", () => {
  it("ログアウトのあとに返ってきた返事は、書かない", () => {
    const c = client();
    setOwnMe(c, { id: "A" } as never);
    expect(c.getQueryData(ownerKeys.me)).toBeUndefined();
  });

  it("同じ人なら書き換え、別の人になっていたら書かない", () => {
    const c = client();
    c.setQueryData(ownerKeys.me, { id: "B", name: "b" });
    setOwnMe(c, { id: "A", name: "a" } as never);
    expect(c.getQueryData(ownerKeys.me)).toEqual({ id: "B", name: "b" });
    setOwnMe(c, { id: "B", name: "b2" } as never);
    expect(c.getQueryData(ownerKeys.me)).toEqual({ id: "B", name: "b2" });
  });
});

describe("HTML に入ってきた内容の鮮度", () => {
  const staleAt = (dataUpdatedAt: number) => {
    const { staleTime } = friendBookOptions("t".repeat(22));
    return typeof staleTime === "function" ? staleTime({ state: { dataUpdatedAt } } as never) : staleTime;
  };

  it("開いたばかりの HTML の内容は、すぐには取り直さない", () => {
    expect(staleAt(performance.timeOrigin)).toBeGreaterThan(0);
  });

  it("端末から戻した内容は、新しくても必ず取り直す（止めたリンクを見せ続けない）", () => {
    expect(staleAt(Date.now() - 1000)).toBe(0);
  });
});
