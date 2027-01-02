import { type Context, Hono } from "hono";
import type { SavedListResponse, SavedListsResponse, ViewerResponse } from "../../shared/types";
import { ListId, ListToken, PhotoId, PlaceId, type UserId } from "../domain/ids";
import { savedMemo } from "../domain/savedList";
import { text } from "../domain/values";
import type { ListLinksPort } from "../ports/listLinks";
import type { PhotoStoragePort } from "../ports/photos";
import type { PlacesPort } from "../ports/places";
import type { SavedListsPort } from "../ports/savedLists";
import type { listSaved, openSaved, savedListPhoto, savedWith, saveList, writeListMemo, writePlaceMemo } from "../usecases/savedLists";
import { onlyField, readBody } from "./body";
import type { AppEnv } from "./env";
import { failed } from "./failure";
import { photoResponse } from "./photo";
import { toBookJson } from "./sharedBook";

// トークンは URL に入れず、本文で受け取る（ログに残さないため）
const parseSave = onlyField("token", text("リンク", 200, { min: 1 }), { kind: "unspecified", label: "リンク" });
const parseMemo = onlyField("memo", savedMemo, { kind: "unspecified", label: "メモ" });

const NO_STORE = { "Cache-Control": "no-store" };

/** /api/owner/saved と、リストのリンクを開いた人自身の状態 /api/l/:token/viewer */
export function savedListRoutes({ save, list, open, writeList, writePlace, remove, findPhoto, openPhoto, viewerOf, targetOf, isSaved, copiedSources }: {
  save: ReturnType<typeof saveList>;
  list: ReturnType<typeof listSaved>;
  open: ReturnType<typeof openSaved>;
  writeList: ReturnType<typeof writeListMemo>;
  writePlace: ReturnType<typeof writePlaceMemo>;
  remove: SavedListsPort["remove"];
  findPhoto: ReturnType<typeof savedListPhoto>;
  openPhoto: PhotoStoragePort["open"];
  /** 見ている人。ログインしていなければ null */
  viewerOf: (c: Context) => Promise<UserId | null>;
  targetOf: ListLinksPort["targetOf"];
  isSaved: ReturnType<typeof savedWith>;
  copiedSources: PlacesPort["copiedSources"];
}) {
  const app = new Hono<AppEnv>();
  const respond = photoResponse({ open: openPhoto });

  app.get("/l/:token/viewer", async (c) => {
    const token = ListToken(c.req.param("token"));
    const target = await targetOf(token);
    if (!target) return failed(c, { kind: "dead_link" });
    const viewer = await viewerOf(c);
    const own = viewer === target.owner;
    const saved = viewer !== null && !own && (await isSaved(viewer, target.listId, token));
    return c.json<ViewerResponse>({ userId: viewer, own, saved }, 200, NO_STORE);
  });

  app.get("/owner/saved", async (c) => {
    const items = await list(c.get("userId"));
    return c.json<SavedListsResponse>(
      {
        lists: items.map(({ saved, book }) => ({
          listId: saved.listId,
          memos: saved.placeMemos.length + (saved.memo ? 1 : 0),
          live: book && {
            name: book.list.name,
            ownerName: book.ownerName,
            places: book.places.length,
            photoIds: book.places.flatMap((p) => p.photoIds.slice(0, 1)).slice(0, 3),
          },
        })),
      },
      200,
      NO_STORE,
    );
  });

  app.post("/owner/saved", async (c) => {
    const token = await readBody(c, parseSave);
    if (!token.ok) return failed(c, token.error);
    const saved = await save(c.get("userId"), ListToken(token.value));
    return saved.ok ? c.json({ listId: saved.value }) : failed(c, saved.error);
  });

  app.get("/owner/saved/:id", async (c) => {
    const viewer = c.get("userId");
    const item = await open(viewer, ListId(c.req.param("id")));
    if (!item.ok) return failed(c, item.error);
    const { saved, live } = item.value;
    return c.json<SavedListResponse>(
      {
        book: live && toBookJson({ ownerName: live.book.ownerName, places: live.book.places, lists: [live.book.list] }),
        memo: saved.memo,
        placeMemos: saved.placeMemos.map(({ placeId, name, memo }) => ({ placeId, name, memo })),
        copiedIds: live ? await copiedSources(viewer) : [],
      },
      200,
      NO_STORE,
    );
  });

  app.get("/owner/saved/:id/photos/:photo", async (c) => {
    const photo = await findPhoto(c.get("userId"), ListId(c.req.param("id")), PhotoId(c.req.param("photo")));
    const response = photo && (await respond(photo, { cacheControl: "private, no-store", size: c.req.query("size") }));
    return response ?? failed(c, { kind: "dead_link" });
  });

  app.put("/owner/saved/:id/memo", async (c) => {
    const memo = await readBody(c, parseMemo);
    if (!memo.ok) return failed(c, memo.error);
    const written = await writeList(c.get("userId"), ListId(c.req.param("id")), memo.value);
    return written.ok ? c.json({ ok: true }) : failed(c, written.error);
  });

  app.put("/owner/saved/:id/places/:place/memo", async (c) => {
    const memo = await readBody(c, parseMemo);
    if (!memo.ok) return failed(c, memo.error);
    const written = await writePlace(c.get("userId"), ListId(c.req.param("id")), PlaceId(c.req.param("place")), memo.value);
    return written.ok ? c.json({ ok: true }) : failed(c, written.error);
  });

  app.delete("/owner/saved/:id", async (c) => {
    await remove(c.get("userId"), ListId(c.req.param("id")));
    return c.json({ ok: true });
  });

  return app;
}
