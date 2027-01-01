import { Hono } from "hono";
import type { AppEnv } from "../http/env";
import { mcpRoutes } from "../http/mcp";
import { searchRoutes } from "../http/search";
import { d1Places } from "../io/d1Places";
import { d1SearchCache } from "../io/d1SearchCache";
import { googleLinks } from "../io/googleLinks";
import { nominatim } from "../io/nominatim";
import { now } from "../io/system";
import { changePlace } from "../usecases/places";
import { addressAt, searchPlaces } from "../usecases/search";
import type { Outside } from "./outside";

/** 検索と MCP。searchPlaces は index.ts が質問の組み立てにも渡す */
export function wireSearch({ env, fetcher }: Outside) {
  const places = d1Places(env.DB);
  const lookup = { geocoder: nominatim(fetcher), cache: d1SearchCache(env.DB), now };
  const search = searchPlaces({ ...lookup, links: googleLinks(fetcher) });

  return {
    searchPlaces: search,
    routes: new Hono<AppEnv>()
      .route("/api/owner", searchRoutes({ search, locate: addressAt(lookup) }))
      .route("/mcp", mcpRoutes({ list: places.list, countTags: places.countTags, search, change: changePlace({ places, now }) })),
  };
}
