import { Hono } from "hono";
import type { AppEnv } from "../http/env";
import { friendLinkRoutes } from "../http/friendLinks";
import { listLinkRoutes } from "../http/listLinks";
import { listRoutes } from "../http/lists";
import { receivedRoutes } from "../http/received";
import { viewerWith } from "../http/session";
import { savedListRoutes } from "../http/savedLists";
import { friendBookJson, listBookJson, sharedBookRoutes } from "../http/sharedBook";
import { sharedPageRoutes } from "../http/sharedPage";
import { d1FriendLinks } from "../io/d1FriendLinks";
import { d1ListLinks } from "../io/d1ListLinks";
import { d1Lists } from "../io/d1Lists";
import { d1Places } from "../io/d1Places";
import { d1Received } from "../io/d1Received";
import { d1SavedLists } from "../io/d1SavedLists";
import { d1Sessions } from "../io/d1Sessions";
import { d1SharedBook } from "../io/d1SharedBook";
import { r2PhotoStorage } from "../io/r2PhotoStorage";
import { newId, newToken, now } from "../io/system";
import { tokenHash } from "../io/tokenHash";
import { addLink, changeLink } from "../usecases/friendLinks";
import { FriendToken } from "../domain/ids";
import { openListLink, shareList, unshareList } from "../usecases/listLinks";
import { addList, changeList, chooseLists } from "../usecases/lists";
import { listReceived, receivedLink, receivedPhoto, receiveLink } from "../usecases/received";
import { listSaved, openSaved, savedListPhoto, savedWith, saveList, writeListMemo, writePlaceMemo } from "../usecases/savedLists";
import type { Outside } from "./outside";

/** リスト・友達リンク・リストのリンク・友達の画面 */
export function wireBook({ env }: Outside) {
  const places = d1Places(env.DB);
  const lists = d1Lists(env.DB);
  const links = d1FriendLinks(env.DB);
  const viewerOf = viewerWith({ find: d1Sessions(env.DB).find, now });
  const { read, findPhoto, readList, findListPhoto } = d1SharedBook(env.DB);
  const listLinks = d1ListLinks(env.DB);
  const received = d1Received(env.DB);
  const saved = d1SavedLists(env.DB);
  const openList = openListLink({ links: listLinks, readList });
  const reading = { linkOf: listLinks.linkOf, readList, hash: tokenHash };
  const openSavedList = openSaved({ saved, ...reading });
  const { open } = r2PhotoStorage(env.PHOTOS);

  return new Hono<AppEnv>()
    .route(
      "/",
      sharedPageRoutes({
        shell: (url) => env.ASSETS.fetch(new URL("/", url)),
        listBook: async (token) => {
          const book = await listBookJson(openList, token);
          return book.ok ? book.value : null;
        },
        friendBook: async (token) => {
          const owner = await links.ownerOf(FriendToken(token));
          return owner && friendBookJson(read, owner);
        },
      }),
    )
    .route(
      "/api",
      sharedBookRoutes({
        ownerOf: links.ownerOf,
        read,
        findPhoto,
        openList,
        listTargetOf: listLinks.targetOf,
        findListPhoto,
        open,
        viewerOf,
        copiedSources: places.copiedSources,
      }),
    )
    .route(
      "/api",
      savedListRoutes({
        save: saveList({ openList, saved, hash: tokenHash, now }),
        list: listSaved({ saved, ...reading }),
        open: openSavedList,
        writeList: writeListMemo({ open: openSavedList, saved }),
        writePlace: writePlaceMemo({ open: openSavedList, saved }),
        remove: saved.remove,
        findPhoto: savedListPhoto({ open: openSavedList, findListPhoto }),
        openPhoto: open,
        viewerOf,
        targetOf: listLinks.targetOf,
        isSaved: savedWith({ saved, hash: tokenHash }),
        copiedSources: places.copiedSources,
      }),
    )
    .route("/api/owner", listLinkRoutes({ list: listLinks.list, share: shareList({ links: listLinks, newToken, now }), unshare: unshareList({ links: listLinks, lists }) }))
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
    .route("/api/owner/friends", friendLinkRoutes({ list: links.list, add: addLink({ links, newId, newToken, now }), change: changeLink({ links, newToken, now }) }))
    .route(
      "/api/owner/received",
      receivedRoutes({
        receive: receiveLink({ received, read, now }),
        list: listReceived({ received, read }),
        find: receivedLink({ received }),
        findPhoto: receivedPhoto({ received, findPhoto }),
        remove: received.removeSender,
        open,
      }),
    );
}
