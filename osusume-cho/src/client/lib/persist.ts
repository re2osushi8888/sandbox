import type { QueryClient } from "@tanstack/react-query";
import type { PersistedClient, Persister } from "@tanstack/react-query-persist-client";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { ApiFailure } from "./api";
import type { StorageLike } from "./device";

// 端末に残すもの（localStorage）の決まり。ここが唯一の入口。
//
// 【守ること】端末に残してよいのは、持ち主の me・場所・リスト・受け取った帳面の一覧（トークンは入っていない）と、開いた友達の帳面だけ。許可を列挙する方式で、書いていないものは残らない。
//   友達リンクと質問の一覧はトークンを含むので残さない。質問の画面と「友達からの見え方」もメモリだけに置く。
//   友達の帳面の鍵は、トークンそのものではなくハッシュ（linkId）。サーバーが断った内容（404 など）は、端末から消える。

/** 残す形を変えたら、手で上げる。古い版の内容は捨てられる */
export const OWNER_SCHEMA_VERSION = 1;
export const PERSIST_BUSTER = `osusume-owner-v${OWNER_SCHEMA_VERSION}`;
export const PERSIST_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
export const PERSIST_KEY = "osusume:query-cache";
/** ログアウトなどを、開いたままの別のタブに知らせる鍵（中身は時刻だけ） */
export const WIPED_KEY = "osusume:wiped";
/** この端末で最後にログインした人の id。別の人になったことは、開いたままの別のタブにもこの鍵で伝わる */
export const USER_KEY = "osusume:user";

/** 別のタブで、別の人がログインした（storage イベントは、値が変わったときだけ、ほかのタブに届く） */
export const isUserSwitch = (e: { key: string | null; oldValue: string | null; newValue: string | null }): boolean =>
  e.key === USER_KEY && e.oldValue !== null && e.newValue !== null && e.oldValue !== e.newValue;

/** 持ち主の query の種類。鍵は ["owner", "me"] と ["owner", userId, 種類] の2つの形だけ */
const OWNER_KINDS: ReadonlySet<unknown> = new Set(["places", "lists", "received"]);

export function isPersistableKey(key: readonly unknown[]): boolean {
  if (key[0] === "friend") return key.length === 2 && typeof key[1] === "string";
  if (key[0] !== "owner") return false;
  if (key.length === 2) return key[1] === "me";
  return key.length === 3 && typeof key[1] === "string" && OWNER_KINDS.has(key[2]);
}

/** サーバーが「見せない」と答えた。通信が切れたのとは違い、前の内容を残してはいけない */
export const isRefusal = (error: unknown): boolean => error instanceof ApiFailure && (error.kind === "not_found" || error.kind === "owner_only" || error.kind === "login");

/** 取り直しに失敗しても（status が error でも）、内容があれば残す。通信が切れただけで端末の内容が消えないように */
export const shouldDehydrateQuery = (query: { queryKey: readonly unknown[]; state: { data?: unknown; error?: unknown } }): boolean =>
  query.state.data !== undefined && !isRefusal(query.state.error) && isPersistableKey(query.queryKey);

type Saved = PersistedClient["clientState"]["queries"][number];

/** 書き換えられた・壊れた値で画面が落ちないよう、大枠の形を確かめる */
function hasShape(q: Saved): boolean {
  const data = q.state?.data as Record<string, unknown> | undefined;
  if (!data || typeof data !== "object") return false;
  if (q.queryKey[0] === "friend") return Array.isArray(data.places) && Array.isArray(data.lists);
  return q.queryKey.length === 2 ? typeof data.id === "string" : Array.isArray(data);
}

/** timestamp は保存のたびに新しくなるので、内容ごとに、最後に取れた時刻でも捨てる */
const isFresh = (q: Saved, now: number): boolean => typeof q.state.dataUpdatedAt === "number" && now - q.state.dataUpdatedAt <= PERSIST_MAX_AGE;

/** 復元するとき、許可した鍵だけ・持ち主は1人分だけに絞る。前回の取り直しの失敗は持ち越さない */
export function sanitizeClient(raw: unknown, now = Date.now()): PersistedClient | undefined {
  const c = raw as Partial<PersistedClient> | null | undefined;
  if (!c || typeof c !== "object" || typeof c.timestamp !== "number" || typeof c.buster !== "string") return undefined;
  const all = c.clientState?.queries;
  if (!Array.isArray(all)) return undefined;
  const valid = all.filter((q) => Array.isArray(q?.queryKey) && isPersistableKey(q.queryKey) && hasShape(q) && isFresh(q, now));
  const id = (valid.find((q) => q.queryKey[0] === "owner" && q.queryKey.length === 2)?.state.data as { id: string } | undefined)?.id;
  const queries = valid
    .filter((q) => q.queryKey[0] === "friend" || (id !== undefined && (q.queryKey.length === 2 || q.queryKey[1] === id)))
    .map((q) => ({ ...q, state: { ...q.state, status: "success" as const, error: null, fetchStatus: "idle" as const, fetchFailureCount: 0, fetchFailureReason: null } }));
  if (queries.length === 0) return undefined;
  return { ...c, clientState: { mutations: [], queries } } as PersistedClient;
}

/** 書けない・読めない・壊れているときも、画面は止めない（残らないだけ）。残すものが無ければ、鍵ごと消す */
export function createOwnerPersister(storage: StorageLike | null): Persister {
  const inner = createSyncStoragePersister({ storage, key: PERSIST_KEY, throttleTime: 200 });
  const remove = () => {
    try {
      inner.removeClient();
    } catch {
      // 消せない環境には、残っている心配も小さい
    }
  };
  return {
    persistClient(client) {
      try {
        if (client.clientState.queries.length === 0) remove();
        else void inner.persistClient(client);
      } catch {
        // 満杯などで書けなくても、使えなくはならない
      }
    },
    restoreClient() {
      try {
        const client = sanitizeClient(inner.restoreClient());
        if (!client) remove();
        return client;
      } catch {
        remove();
        return undefined;
      }
    },
    removeClient: remove,
  };
}

// ---------- 消す ----------

/** 消したあとに返ってきた古い取得が、新しい状態を書かないようにするための世代 */
let epoch = 0;
export const cacheEpoch = () => epoch;

/** メモリと端末の両方から、内容を消す（ログアウト・ログインが切れた・退会）。別のタブにも知らせる */
export function wipeOwnerCache(client: QueryClient, persister: Persister, storage: StorageLike | null) {
  const had = client.getQueryCache().findAll({ queryKey: ["owner"] }).some((q) => q.state.data !== undefined);
  epoch++;
  // client.clear() は使わない。401 が続けて届くと、出したばかりのログイン画面の取得（["auth"]）まで消えて、読み込み中のまま止まる
  client.removeQueries({ predicate: (q) => q.queryKey[0] !== "auth" });
  void persister.removeClient();
  if (!had) return;
  try {
    storage?.setItem(WIPED_KEY, String(Date.now()));
  } catch {
    // 知らせられなくても、このタブと端末からは消えている
  }
}

/** 別のタブで消されたとき。このタブのメモリに残った持ち主の内容を、端末へ書き戻さない */
export function forgetOwnerCache(client: QueryClient, persister: Persister) {
  epoch++;
  client.removeQueries({ queryKey: ["owner"] });
  void persister.removeClient();
}

/** me が前と別の人になったとき、前の人の内容を消す。me 自身は残す。消したら true */
export function dropPreviousUser(client: QueryClient, persister: Persister, previousId: string | undefined, nextId: string): boolean {
  if (previousId === undefined || previousId === nextId) return false;
  epoch++;
  client.removeQueries({ predicate: (q) => !(q.queryKey.length === 2 && q.queryKey[0] === "owner" && q.queryKey[1] === "me") });
  void persister.removeClient();
  return true;
}
