import { dehydrate, QueryClient } from "@tanstack/react-query";
import { persistQueryClientRestore, persistQueryClientSave } from "@tanstack/react-query-persist-client";
import { describe, expect, it } from "vitest";
import { ApiFailure } from "./api";
import { createOwnerPersister, dropPreviousUser, isPersistableKey, isUserSwitch, PERSIST_BUSTER, PERSIST_KEY, PERSIST_MAX_AGE, sanitizeClient, shouldDehydrateQuery, USER_KEY, WIPED_KEY, wipeOwnerCache } from "./persist";
import { linkId, patchData } from "./queries";
import { shouldRetry } from "./queryClient";

function fakeStorage(opts: { full?: boolean } = {}) {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (opts.full) throw new DOMException("full", "QuotaExceededError");
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
  };
}

const me = (id: string) => ({ id, name: "n" });

function seed(client: QueryClient, uid = "u1") {
  client.setQueryData(["owner", "me"], me(uid));
  client.setQueryData(["owner", uid, "places"], [{ id: "p" }]);
  client.setQueryData(["owner", uid, "lists"], []);
  client.setQueryData(["owner", uid, "friends"], [{ token: "secret" }]);
  client.setQueryData(["owner", uid, "questions"], [{ token: "secret" }]);
  client.setQueryData(["friend", "hash"], { places: [], lists: [] });
  client.setQueryData(["question", "tok"], { body: "q" });
  client.setQueryData(["preview"], { places: [] });
}

const persistKeys = (client: QueryClient) => dehydrate(client, { shouldDehydrateQuery }).queries.map((q) => q.queryKey.join("/")).sort();

describe("端末に残す許可", () => {
  it("持ち主と友達の帳面の鍵だけを通す", () => {
    expect(isPersistableKey(["owner", "me"])).toBe(true);
    expect(isPersistableKey(["owner", "u1", "places"])).toBe(true);
    expect(isPersistableKey(["owner", "u1", "secret"])).toBe(false);
    expect(isPersistableKey(["owner", "u1"])).toBe(false);
    expect(isPersistableKey(["owner", "u1", "places", "x"])).toBe(false);
    expect(isPersistableKey(["friend", "hash"])).toBe(true);
    expect(isPersistableKey(["owner", "u1", "friends"])).toBe(false);
    expect(isPersistableKey(["owner", "u1", "questions"])).toBe(false);
    expect(isPersistableKey(["question", "tok"])).toBe(false);
    expect(isPersistableKey(["preview"])).toBe(false);
    expect(isPersistableKey([])).toBe(false);
  });

  it("トークンを含む一覧・質問・友達からの見え方は、成功していても残らない", () => {
    const client = new QueryClient();
    seed(client);
    expect(persistKeys(client)).toEqual(["friend/hash", "owner/me", "owner/u1/lists", "owner/u1/places"]);
  });

  it("残すものが無いときは、端末に何も書かない（鍵も作らない）", async () => {
    const storage = fakeStorage();
    const persister = createOwnerPersister(storage);
    const client = new QueryClient();
    client.setQueryData(["question", "tok"], { body: "q" });
    await persistQueryClientSave({ queryClient: client, persister, buster: PERSIST_BUSTER, dehydrateOptions: { shouldDehydrateQuery } });
    await new Promise((r) => setTimeout(r, 300));
    expect(storage.data.size).toBe(0);
  });

  it("取り直しが通信で失敗しても残し、サーバーが断ったら残さない", async () => {
    const client = new QueryClient();
    const key = ["friend", "hash"];
    const fail = (error: ApiFailure) => client.fetchQuery({ queryKey: key, staleTime: 0, retry: false, queryFn: () => Promise.reject(error) }).catch(() => undefined);
    client.setQueryData(key, { places: [], lists: [] });
    await fail(new ApiFailure("x", 0, "network"));
    expect(persistKeys(client)).toEqual(["friend/hash"]);
    await fail(new ApiFailure("x", 404, "not_found"));
    expect(persistKeys(client)).toEqual([]);
  });

  it("友達の帳面の鍵には、トークンを書かない。同じリンクは同じ鍵", () => {
    expect(linkId("abcdefgh")).not.toContain("abcdefgh");
    expect(linkId("abcdefgh")).toBe(linkId("abcdefgh"));
    expect(linkId("abcdefgh")).not.toBe(linkId("abcdefgi"));
  });
});

describe("復元", () => {
  const saved = (queries: unknown[]) => ({ timestamp: Date.now(), buster: PERSIST_BUSTER, clientState: { mutations: [], queries } });
  const q = (queryKey: unknown[], data: unknown) => ({ queryKey, queryHash: JSON.stringify(queryKey), state: { status: "success", data, dataUpdatedAt: Date.now() } });

  it("別の人の内容・許可に無い鍵は捨てる", () => {
    const book = { places: [], lists: [] };
    const c = sanitizeClient(saved([q(["owner", "me"], me("u1")), q(["owner", "u1", "places"], []), q(["owner", "u1", "lists"], "x"), q(["owner", "u2", "places"], []), q(["friend", "h"], book), q(["friend", "bad"], {}), q(["question", "t"], {})]));
    expect(c?.clientState.queries.map((x) => x.queryKey.join("/"))).toEqual(["owner/me", "owner/u1/places", "friend/h"]);
  });

  it("me が無い・壊れている内容は、丸ごと捨てる", () => {
    expect(sanitizeClient(saved([q(["owner", "u1", "places"], [])]))).toBeUndefined();
    expect(sanitizeClient(saved([q(["owner", "me"], { id: 1 })]))).toBeUndefined();
    expect(sanitizeClient({ timestamp: "x" })).toBeUndefined();
    expect(sanitizeClient(null)).toBeUndefined();
  });

  it("buster が違う・7日を過ぎた内容は戻さず、端末からも消す", async () => {
    for (const patch of [{ buster: "osusume-owner-v0" }, { timestamp: Date.now() - PERSIST_MAX_AGE - 1000 }]) {
      const storage = fakeStorage();
      const persister = createOwnerPersister(storage);
      storage.data.set(PERSIST_KEY, JSON.stringify({ ...saved([q(["owner", "me"], me("u1"))]), ...patch }));
      const client = new QueryClient();
      await persistQueryClientRestore({ queryClient: client, persister, buster: PERSIST_BUSTER, maxAge: PERSIST_MAX_AGE });
      expect(client.getQueryData(["owner", "me"])).toBeUndefined();
      expect(storage.data.size).toBe(0);
    }
  });

  it("同じ buster で新しければ戻す。壊れた JSON は消して、落ちない", async () => {
    const storage = fakeStorage();
    const persister = createOwnerPersister(storage);
    storage.data.set(PERSIST_KEY, JSON.stringify(saved([q(["owner", "me"], me("u1"))])));
    const client = new QueryClient();
    await persistQueryClientRestore({ queryClient: client, persister, buster: PERSIST_BUSTER, maxAge: PERSIST_MAX_AGE });
    expect(client.getQueryData(["owner", "me"])).toEqual(me("u1"));

    storage.data.set(PERSIST_KEY, "{broken");
    expect(persister.restoreClient()).toBeUndefined();
    expect(storage.data.size).toBe(0);
  });
});

describe("古くなった内容", () => {
  it("7日より長く取り直していない友達の帳面は、ほかを保存し続けていても戻さない", () => {
    const now = Date.now();
    const book = (hash: string, days: number) => ({ queryKey: ["friend", hash], queryHash: hash, state: { status: "success", data: { places: [], lists: [] }, dataUpdatedAt: now - days * 86_400_000 } });
    const c = sanitizeClient({ timestamp: now, buster: PERSIST_BUSTER, clientState: { mutations: [], queries: [book("new", 6), book("old", 8)] } });
    expect(c?.clientState.queries.map((q) => q.queryKey[1])).toEqual(["new"]);
  });
});

describe("別のタブのログイン", () => {
  it("別の人になったときだけ知らせる", () => {
    expect(isUserSwitch({ key: USER_KEY, oldValue: '"A"', newValue: '"B"' })).toBe(true);
    expect(isUserSwitch({ key: USER_KEY, oldValue: '"A"', newValue: '"A"' })).toBe(false);
    expect(isUserSwitch({ key: USER_KEY, oldValue: null, newValue: '"A"' })).toBe(false);
    expect(isUserSwitch({ key: "other", oldValue: '"A"', newValue: '"B"' })).toBe(false);
  });
});

describe("使えない・満杯の localStorage", () => {
  it("storage が無くても、書き込みも復元も消去も落ちない", async () => {
    const persister = createOwnerPersister(null);
    const client = new QueryClient();
    seed(client);
    await persistQueryClientSave({ queryClient: client, persister, buster: PERSIST_BUSTER, dehydrateOptions: { shouldDehydrateQuery } });
    expect(persister.restoreClient()).toBeUndefined();
    expect(() => persister.removeClient()).not.toThrow();
  });

  it("満杯で書けなくても落ちない", async () => {
    const persister = createOwnerPersister(fakeStorage({ full: true }));
    const client = new QueryClient();
    seed(client);
    await expect(persistQueryClientSave({ queryClient: client, persister, buster: PERSIST_BUSTER, dehydrateOptions: { shouldDehydrateQuery } })).resolves.toBeUndefined();
  });
});

describe("別の人になったとき・ログアウトしたとき", () => {
  it("ログアウトなどで、メモリと端末の両方から消える", () => {
    const storage = fakeStorage();
    const persister = createOwnerPersister(storage);
    storage.data.set(PERSIST_KEY, "{}");
    const client = new QueryClient();
    seed(client);
    client.setQueryData(["auth"], { signup: true });
    wipeOwnerCache(client, persister, storage);
    expect(storage.data.has(WIPED_KEY)).toBe(true);
    storage.data.delete(WIPED_KEY);
    // ログイン画面が使っている取得は残す
    expect(client.getQueryCache().getAll().map((q) => q.queryKey)).toEqual([["auth"]]);
    expect(storage.data.size).toBe(0);
  });

  it("me が別の人になったら、前の人の内容を消し、me は残す", () => {
    const storage = fakeStorage();
    const persister = createOwnerPersister(storage);
    const client = new QueryClient();
    seed(client, "u1");
    expect(dropPreviousUser(client, persister, "u1", "u1")).toBe(false);
    expect(client.getQueryData(["owner", "u1", "places"])).toBeDefined();
    expect(dropPreviousUser(client, persister, undefined, "u2")).toBe(false);

    expect(dropPreviousUser(client, persister, "u1", "u2")).toBe(true);
    expect(client.getQueryData(["owner", "u1", "places"])).toBeUndefined();
    expect(client.getQueryData(["friend", "hash"])).toBeUndefined();
    expect(client.getQueryData(["owner", "me"])).toBeDefined();
  });
});

describe("取得の決まり", () => {
  it("4xx は戻さず、通信が切れたときだけ2回まで", () => {
    expect(shouldRetry(0, new ApiFailure("x", 404, "not_found"))).toBe(false);
    expect(shouldRetry(0, new ApiFailure("x", 401, "login"))).toBe(false);
    expect(shouldRetry(0, new ApiFailure("x", 400, "other"))).toBe(false);
    expect(shouldRetry(0, new ApiFailure("x", 0, "network"))).toBe(true);
    expect(shouldRetry(1, new ApiFailure("x", 0, "network"))).toBe(true);
    expect(shouldRetry(2, new ApiFailure("x", 0, "network"))).toBe(false);
  });

  it("取得の最中の変更は、あとから返った古い結果に上書きされない", async () => {
    const client = new QueryClient();
    const key = ["owner", "u1", "places"];
    client.setQueryData(key, ["a"]);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const fetching = client.fetchQuery({ queryKey: key, staleTime: 0, queryFn: async () => (await gate, ["a-old-server"]) }).catch(() => undefined);
    await patchData<string[]>(client, key, (l) => [...l, "b"]);
    release();
    await fetching;
    expect(client.getQueryData(key)).toEqual(["a", "b"]);
  });
});

describe("受け取った帳面の一覧", () => {
  it("is kept for its owner only, and dropped when another person logs in or logs out", () => {
    const saved = (uid: string) => ({
      timestamp: Date.now(),
      buster: PERSIST_BUSTER,
      clientState: {
        mutations: [],
        queries: [
          { queryKey: ["owner", "me"], state: { data: { id: "b" }, dataUpdatedAt: Date.now() } },
          { queryKey: ["owner", uid, "received"], state: { data: [{ id: "l", name: "A" }], dataUpdatedAt: Date.now() } },
        ],
      },
    });
    expect(sanitizeClient(saved("b"))!.clientState.queries.map((q) => q.queryKey)).toContainEqual(["owner", "b", "received"]);
    expect(sanitizeClient(saved("a"))!.clientState.queries.map((q) => q.queryKey)).toEqual([["owner", "me"]]);

    const c = new QueryClient();
    const storage = fakeStorage();
    c.setQueryData(["owner", "me"], me("a"));
    c.setQueryData(["owner", "a", "received"], [{ id: "l" }]);
    dropPreviousUser(c, createOwnerPersister(storage), "a", "b");
    expect(c.getQueryData(["owner", "a", "received"])).toBeUndefined();
    c.setQueryData(["owner", "b", "received"], [{ id: "l" }]);
    wipeOwnerCache(c, createOwnerPersister(storage), storage);
    expect(c.getQueryData(["owner", "b", "received"])).toBeUndefined();
  });
});
