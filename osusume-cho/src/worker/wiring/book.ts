import { Hono } from "hono";
import type { AppEnv } from "../http/env";
import { friendLinkRoutes } from "../http/friendLinks";
import { listRoutes } from "../http/lists";
import { viewerWith } from "../http/session";
import { sharedBookRoutes } from "../http/sharedBook";
import { d1FriendLinks } from "../io/d1FriendLinks";
import { d1Lists } from "../io/d1Lists";
import { d1Places } from "../io/d1Places";
import { d1Sessions } from "../io/d1Sessions";
import { d1SharedBook } from "../io/d1SharedBook";
import { r2PhotoStorage } from "../io/r2PhotoStorage";
import { newId, newToken, now } from "../io/system";
import { addLink, changeLink } from "../usecases/friendLinks";
import { addList, changeList, chooseLists } from "../usecases/lists";
import type { Outside } from "./outside";

/** リスト・友達リンク・友達の画面 */
export function wireBook({ env }: Outside) {
  const places = d1Places(env.DB);
  const lists = d1Lists(env.DB);
  const links = d1FriendLinks(env.DB);
  const viewerOf = viewerWith({ find: d1Sessions(env.DB).find, now });
  const { read, findPhoto } = d1SharedBook(env.DB);

  return new Hono<AppEnv>()
    .route("/api", sharedBookRoutes({ ownerOf: links.ownerOf, read, findPhoto, open: r2PhotoStorage(env.PHOTOS).open, viewerOf, copiedSources: places.copiedSources }))
    .route(
      "/api/owner",
      listRoutes({
        list: lists.list,
        add: addList({ lists, newId, now }),
        change: changeList({ lists }),
        remove: lists.remove,
        choose: chooseLists({ places, lists }),
      }),
    )
    .route("/api/owner/friends", friendLinkRoutes({ list: links.list, add: addLink({ links, newId, newToken, now }), change: changeLink({ links, newToken, now }) }));
}
