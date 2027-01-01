import { Hono } from "hono";
import type { AppEnv } from "../http/env";
import { photoRoutes } from "../http/photos";
import { d1Photos } from "../io/d1Photos";
import { r2PhotoStorage } from "../io/r2PhotoStorage";
import { newId } from "../io/system";
import { addPhoto, putSmallPhoto, removePhoto } from "../usecases/photos";
import type { Outside } from "./outside";

export function wirePhotos({ env }: Outside) {
  const photos = d1Photos(env.DB);
  const photoStorage = r2PhotoStorage(env.PHOTOS);

  return new Hono<AppEnv>().route(
    "/api/owner",
    photoRoutes({
      add: addPhoto({ photos, photoStorage, newId }),
      putSmall: putSmallPhoto({ photos, photoStorage }),
      find: photos.find,
      open: photoStorage.open,
      remove: removePhoto({ photos, photoStorage }),
    }),
  );
}
