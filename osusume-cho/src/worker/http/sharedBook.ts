import { type Context, Hono } from "hono";
import { regionOf } from "../../shared/region";
import type { BookResponse, CopiesResponse, FriendPlace } from "../../shared/types";
import { FriendToken, type ListId, ListToken, PhotoId, type UserId } from "../domain/ids";
import type { DeadLink } from "../domain/errors";
import { mapsUrlOf } from "../domain/maps";
import { ok, type Result } from "../domain/result";
import type { ListedPlace, SharedBook } from "../domain/sharedBook";
import type { FriendLinksPort } from "../ports/friendLinks";
import type { ListLinksPort } from "../ports/listLinks";
import type { PhotoStoragePort } from "../ports/photos";
import type { PlacesPort } from "../ports/places";
import type { SharedBookPort } from "../ports/sharedBook";
import type { openListLink } from "../usecases/listLinks";
import type { AppEnv } from "./env";
import { failed } from "./failure";
import { toListJson } from "./listJson";
import { photoResponse } from "./photo";

// address は県と市だけにして返す
function toFriendPlace(place: ListedPlace): FriendPlace {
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
    // 「行きたい」が来るのはリストのリンクだけ。友達の帳面の JSON には、この項目は出ない
    ...(place.status === "want" ? { want: true as const } : {}),
  };
}

export const toBookJson = ({ ownerName, places, lists }: { ownerName: string; places: readonly ListedPlace[]; lists: SharedBook["lists"] }): BookResponse => ({ ownerName, places: places.map(toFriendPlace), lists: lists.map(toListJson) });

// リンクから見えるものは、この2つだけが作る（JSON の経路と、HTML に入れる最初の返事の両方が使う）
export const friendBookJson = async (read: SharedBookPort["read"], owner: UserId): Promise<BookResponse> => toBookJson(await read(owner));

export const listBookJson = async (openList: ReturnType<typeof openListLink>, token: string): Promise<Result<BookResponse, DeadLink>> => {
  const opened = await openList(ListToken(token));
  if (!opened.ok) return opened;
  const { ownerName, places, list } = opened.value.book;
  return ok(toBookJson({ ownerName, places, lists: [list] }));
};

/** /api のうち、友達リンク（/b/:token）、リストのリンク（/l/:token）、自分用の「友達からの見え方」 */
export function sharedBookRoutes({ ownerOf, read, findPhoto, openList, listTargetOf, findListPhoto, open, viewerOf, copiedSources }: {
  ownerOf: FriendLinksPort["ownerOf"];
  read: SharedBookPort["read"];
  findPhoto: SharedBookPort["findPhoto"];
  openList: ReturnType<typeof openListLink>;
  listTargetOf: ListLinksPort["targetOf"];
  findListPhoto: SharedBookPort["findListPhoto"];
  open: PhotoStoragePort["open"];
  /** 見ている人。ログインしていなければ null */
  viewerOf: (c: Context) => Promise<UserId | null>;
  copiedSources: PlacesPort["copiedSources"];
}) {
  const app = new Hono<AppEnv>();
  const respond = photoResponse({ open });

  // 止めたリンクの中身がブラウザに残らないようにする
  const book = async (c: Context<AppEnv>) => c.json(await friendBookJson(read, c.get("userId")), 200, { "Cache-Control": "no-store" });

  const photo = async (c: Context<AppEnv>, id: string, cacheControl: string, listId?: ListId) => {
    const owner = c.get("userId");
    const stored = await (listId === undefined ? findPhoto(owner, PhotoId(id)) : findListPhoto(owner, listId, PhotoId(id)));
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
  const copies = async (c: Context<AppEnv>) => {
    const viewer = await viewerOf(c);
    const canCopy = viewer !== null && viewer !== c.get("userId");
    return c.json<CopiesResponse>({ canCopy, copiedIds: canCopy ? await copiedSources(viewer) : [] }, 200, { "Cache-Control": "no-store" });
  };
  app.get("/b/:token/copies", copies);

  // リストのリンク。返すのはそのリストの中身だけで、帳面のほかのもの（ほかのリストや場所）は読まない
  app.get("/l/:token/book", async (c) => {
    const book = await listBookJson(openList, c.req.param("token"));
    return book.ok ? c.json(book.value, 200, { "Cache-Control": "no-store" }) : failed(c, book.error);
  });
  app.get("/l/:token/photos/:id", async (c) => {
    const target = await listTargetOf(ListToken(c.req.param("token")));
    if (!target) return failed(c, { kind: "dead_link" });
    c.set("userId", target.owner);
    return photo(c, c.req.param("id"), "private, max-age=3600", target.listId);
  });
  app.get("/l/:token/copies", async (c) => {
    const opened = await openList(ListToken(c.req.param("token")));
    if (!opened.ok) return failed(c, opened.error);
    c.set("userId", opened.value.owner);
    return copies(c);
  });

  return app;
}
