import { Hono } from "hono";
import type { AppEnv } from "../http/env";
import { aiReviewRoutes, placeRoutes } from "../http/places";
import { d1FriendLinks } from "../io/d1FriendLinks";
import { d1ListLinks } from "../io/d1ListLinks";
import { d1Places } from "../io/d1Places";
import { d1Proposals } from "../io/d1Proposals";
import { d1SavedLists } from "../io/d1SavedLists";
import { d1SharedBook } from "../io/d1SharedBook";
import { r2PhotoStorage } from "../io/r2PhotoStorage";
import { newId, now } from "../io/system";
import { tokenHash } from "../io/tokenHash";
import { copyPlace } from "../usecases/copies";
import { openListLink } from "../usecases/listLinks";
import { addPlace, changePlace, removePlace, undoBatch } from "../usecases/places";
import { openSaved } from "../usecases/savedLists";
import type { Outside } from "./outside";

export function wirePlaces({ env }: Outside) {
  const places = d1Places(env.DB);
  const photoStorage = r2PhotoStorage(env.PHOTOS);
  const { read, readList } = d1SharedBook(env.DB);
  const listLinks = d1ListLinks(env.DB);
  const saved = d1SavedLists(env.DB);

  const proposals = d1Proposals(env.DB);

  return new Hono<AppEnv>()
    .route("/api/owner", aiReviewRoutes({ entries: proposals.list, accept: proposals.accept, reject: proposals.reject, confirmBatch: places.confirmBatch, undo: undoBatch({ places, photoStorage }) }))
    .route(
    "/api/owner/places",
    placeRoutes({
      list: places.list,
      add: addPlace({ places, newId, now }),
      copy: copyPlace({ ownerOf: d1FriendLinks(env.DB).ownerOf, read, openList: openListLink({ links: listLinks, readList }), openSaved: openSaved({ saved, linkOf: listLinks.linkOf, readList, hash: tokenHash }), findSaved: saved.find, places, newId, now }),
      change: changePlace({ places, now }),
      remove: removePlace({ places, photoStorage }),
      confirm: places.confirm,
    }),
  );
}
