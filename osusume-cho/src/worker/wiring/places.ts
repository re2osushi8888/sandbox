import { Hono } from "hono";
import type { AppEnv } from "../http/env";
import { placeRoutes } from "../http/places";
import { d1FriendLinks } from "../io/d1FriendLinks";
import { d1Places } from "../io/d1Places";
import { d1SharedBook } from "../io/d1SharedBook";
import { r2PhotoStorage } from "../io/r2PhotoStorage";
import { newId, now } from "../io/system";
import { copyPlace } from "../usecases/copies";
import { addPlace, changePlace, removePlace } from "../usecases/places";
import type { Outside } from "./outside";

export function wirePlaces({ env }: Outside) {
  const places = d1Places(env.DB);
  const photoStorage = r2PhotoStorage(env.PHOTOS);

  return new Hono<AppEnv>().route(
    "/api/owner/places",
    placeRoutes({
      list: places.list,
      add: addPlace({ places, newId, now }),
      copy: copyPlace({ ownerOf: d1FriendLinks(env.DB).ownerOf, read: d1SharedBook(env.DB).read, places, newId, now }),
      change: changePlace({ places, now }),
      remove: removePlace({ places, photoStorage }),
    }),
  );
}
