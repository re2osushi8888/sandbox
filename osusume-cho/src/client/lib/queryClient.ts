import { QueryClient } from "@tanstack/react-query";
import type { PersistQueryClientProviderProps } from "@tanstack/react-query-persist-client";
import { ApiFailure } from "./api";
import { safeStorage } from "./device";
import { createOwnerPersister, forgetOwnerCache, isUserSwitch, PERSIST_BUSTER, PERSIST_MAX_AGE, shouldDehydrateQuery, WIPED_KEY } from "./persist";

/** 4xx は何度やっても同じなので戻さない。通信が切れたときだけ、少し待って2回まで */
export const shouldRetry = (failureCount: number, error: unknown): boolean => failureCount < 2 && error instanceof ApiFailure && error.kind === "network";

export const retryDelay = (failureCount: number): number => 500 * 2 ** failureCount;

export const queryClient = new QueryClient({
  defaultOptions: {
    // 端末から戻した内容が捨てられないよう、残す期間より長く持つ（質問の画面などは、個別に 0 にしている）。
    // networkMode: 端末が圏外と言っていても取りに行って失敗させる（止めて待つと、読み込み中のままになる）
    queries: { retry: shouldRetry, retryDelay, gcTime: PERSIST_MAX_AGE, networkMode: "always", refetchOnReconnect: true },
  },
});

export const storage = safeStorage();
export const persister = createOwnerPersister(storage);

// 別のタブでログアウトした・別の人がログインした。友達の画面だけを開いているタブも、持ち主の内容を書き戻さないようにする
if (typeof window !== "undefined") window.addEventListener("storage", (e) => (e.key === WIPED_KEY || isUserSwitch(e)) && forgetOwnerCache(queryClient, persister));

/** 端末に残すもの。許可は persist.ts の shouldDehydrateQuery だけ（mutation は何も残さない） */
export const persistOptions: PersistQueryClientProviderProps["persistOptions"] = {
  persister,
  maxAge: PERSIST_MAX_AGE,
  buster: PERSIST_BUSTER,
  dehydrateOptions: { shouldDehydrateQuery, shouldDehydrateMutation: () => false },
};
