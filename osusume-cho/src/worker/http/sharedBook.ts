import { type Context, Hono } from "hono";
import { regionOf } from "../../shared/region";
import type { BookResponse, CopiesResponse, FriendPlace } from "../../shared/types";
import { FriendToken, PhotoId, type UserId } from "../domain/ids";
import { mapsUrlOf } from "../domain/maps";
import type { SharedBook, SharedPlace } from "../domain/sharedBook";
import type { FriendLinksPort } from "../ports/friendLinks";
import type { PhotoStoragePort } from "../ports/photos";
import type { PlacesPort } from "../ports/places";
import type { SharedBookPort } from "../ports/sharedBook";
import type { AppEnv } from "./env";
import { failed } from "./failure";
import { toListJson } from "./listJson";
import { photoResponse } from "./photo";

// address は県と市だけにして返す
function toFriendPlace(place: SharedPlace): FriendPlace {
  const { pref, city } = regionOf(place.address);
  return {
    id: place.id,
    name: place.name,
    note: place.note,
    lat: place.position?.lat ?? null,
    lon: place.position?.lon ?? null,
    area: place.area,
    pref,
    city,
    visitedMonth: place.visitedMonth,
    tags: { genre: [...place.tags.genre], scene: [...place.tags.scene] },
    photoIds: [...place.photoIds],
    mapsUrl: mapsUrlOf(place),
  };
}

const toBookJson = ({ ownerName, places, lists }: SharedBook): BookResponse => ({ ownerName, places: places.map(toFriendPlace), lists: lists.map(toListJson) });

/** /api のうち、友達リンク（/b/:token）と、自分用の「友達からの見え方」。どちらも同じ中身を返す */
export function sharedBookRoutes({ ownerOf, read, findPhoto, open, viewerOf, copiedSources }: {
  ownerOf: FriendLinksPort["ownerOf"];
  read: SharedBookPort["read"];
  findPhoto: SharedBookPort["findPhoto"];
  open: PhotoStoragePort["open"];
  /** 見ている人。ログインしていなければ null */
  viewerOf: (c: Context) => Promise<UserId | null>;
  copiedSources: PlacesPort["copiedSources"];
}) {
  const app = new Hono<AppEnv>();
  const respond = photoResponse({ open });

  // 止めたリンクの中身がブラウザに残らないようにする
  const book = async (c: Context<AppEnv>) => c.json(toBookJson(await read(c.get("userId"))), 200, { "Cache-Control": "no-store" });

  const photo = async (c: Context<AppEnv>, id: string, cacheControl: string) => {
    const stored = await findPhoto(c.get("userId"), PhotoId(id));
    const response = stored && (await respond(stored, { cacheControl, size: c.req.query("size") }));
    return response ?? failed(c, { kind: "dead_link" });
  };

  // ログインは index.ts が確かめる
  app.get("/book", book);
  app.get("/photos/:id", (c) => photo(c, c.req.param("id"), "private"));

  // userId は、リンクを作った人。止めたトークンと無いトークンは、どちらも同じ答え
  app.use("/b/:token/*", async (c, next) => {
    const owner = await ownerOf(FriendToken(c.req.param("token")));
    if (!owner) return failed(c, { kind: "dead_link" });
    c.set("userId", owner);
    await next();
  });
  app.get("/b/:token/book", book);
  app.get("/b/:token/photos/:id", (c) => photo(c, c.req.param("id"), "private, max-age=3600"));
  // 見ている人自身のことだけを、その人に返す。ログインしていない人にも 200 で答える（友達の画面でログインを求めない）
  app.get("/b/:token/copies", async (c) => {
    const viewer = await viewerOf(c);
    const canCopy = viewer !== null && viewer !== c.get("userId");
    return c.json<CopiesResponse>({ canCopy, copiedIds: canCopy ? await copiedSources(viewer) : [] }, 200, { "Cache-Control": "no-store" });
  });

  return app;
}
