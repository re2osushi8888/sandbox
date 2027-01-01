import type { PlaceCandidate } from "../../shared/types";
import type { SearchCachePort } from "../ports/search";

/** 外の検索の結果。中身は地図の公開情報だけなので、持ち主で分けない */
export const d1SearchCache = (db: D1Database): SearchCachePort => ({
  find: async (key, since) => {
    const row = await db.prepare("SELECT results FROM search_cache WHERE query = ? AND fetched_at > ?").bind(key, since).first<{ results: string }>();
    return row ? (JSON.parse(row.results) as PlaceCandidate[]) : null;
  },
  save: async (key, candidates, now) => {
    await db.prepare("INSERT OR REPLACE INTO search_cache (query, results, fetched_at) VALUES (?, ?, ?)").bind(key, JSON.stringify(candidates), now).run();
  },
});
