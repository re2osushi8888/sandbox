import { Hono } from "hono";
import type { AppEnv } from "../http/env";
import { mcpRoutes } from "../http/mcp";
import { searchRoutes } from "../http/search";
import { d1ApiKeys } from "../io/d1ApiKeys";
import { d1Lists } from "../io/d1Lists";
import { d1ListLinks } from "../io/d1ListLinks";
import { d1Proposals } from "../io/d1Proposals";
import { d1Places } from "../io/d1Places";
import { d1SearchCache } from "../io/d1SearchCache";
import { googleLinks } from "../io/googleLinks";
import { nominatim } from "../io/nominatim";
import { newId, now } from "../io/system";
import { tokenHash } from "../io/tokenHash";
import { addToListByAi, addWantPlaces, createListByAi } from "../usecases/ai";
import { authenticate } from "../usecases/apiKeys";
import { changePlace } from "../usecases/places";
import { addressAt, searchPlaces } from "../usecases/search";
import type { Outside } from "./outside";

/** 検索と MCP。searchPlaces は index.ts が質問の組み立てにも渡す */
export function wireSearch({ env, fetcher }: Outside) {
  const places = d1Places(env.DB);
  const lists = d1Lists(env.DB);
  const proposals = d1Proposals(env.DB);
  const lookup = { geocoder: nominatim(fetcher), cache: d1SearchCache(env.DB), now };
  const search = searchPlaces({ ...lookup, links: googleLinks(fetcher) });

  return {
    searchPlaces: search,
    routes: new Hono<AppEnv>()
      .route("/api/owner", searchRoutes({ search, locate: addressAt(lookup) }))
      .route("/mcp", mcpRoutes({
        authenticate: authenticate({ keys: d1ApiKeys(env.DB), hash: tokenHash, now }),
        list: places.list,
        countTags: places.countTags,
        search,
        change: changePlace({ places, now }),
        addPlaces: addWantPlaces({ places, search, newId, now }),
        lists: lists.list,
        shared: d1ListLinks(env.DB).list,
        entries: proposals.list,
        createList: createListByAi({ lists, newId, now }),
        addToList: addToListByAi({ proposals, now }),
      })),
  };
}
