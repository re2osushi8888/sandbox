import { type Context, Hono } from "hono";
import { PhotoId, PlaceId } from "../domain/ids";
import { err, ok } from "../domain/result";
import type { PhotoStoragePort, PhotosPort } from "../ports/photos";
import type { addPhoto, photoUsage, putSmallPhoto, ReadUpload, removePhoto } from "../usecases/photos";
import { contentTypeOf, readLimited } from "./body";
import type { AppEnv } from "./env";
import { failed } from "./failure";
import { photoResponse } from "./photo";

const uploadOf =
  (c: Context): ReadUpload =>
  async (maxBytes) =>
    contentTypeOf(c) === "image/jpeg" ? ok(await readLimited(c.req.raw, maxBytes)) : err({ kind: "not_jpeg_type" });

/** /api/owner の下の写真 */
export function photoRoutes({ usage, add, putSmall, find, open, remove }: {
  usage: ReturnType<typeof photoUsage>;
  add: ReturnType<typeof addPhoto>;
  putSmall: ReturnType<typeof putSmallPhoto>;
  find: PhotosPort["find"];
  open: PhotoStoragePort["open"];
  remove: ReturnType<typeof removePhoto>;
}) {
  const app = new Hono<AppEnv>();
  const respond = photoResponse({ open });

  app.get("/photo-usage", async (c) => c.json(await usage(c.get("userId"))));

  app.post("/places/:id/photos", async (c) => {
    const added = await add(c.get("userId"), PlaceId(c.req.param("id")), uploadOf(c));
    return added.ok ? c.json({ id: added.value }, 201) : failed(c, added.error);
  });

  // 小さな版は別の要求で送る（失敗しても写真は保存済み）。送り直すと置き換わる
  app.put("/photos/:id/small", async (c) => {
    const saved = await putSmall(c.get("userId"), PhotoId(c.req.param("id")), uploadOf(c));
    return saved.ok ? c.json({ ok: true }) : failed(c, saved.error);
  });

  app.get("/photos/:id", async (c) => {
    const photo = await find(c.get("userId"), PhotoId(c.req.param("id")));
    const response = photo && (await respond(photo, { cacheControl: "private, max-age=3600", size: c.req.query("size") }));
    return response ?? failed(c, { kind: "not_found", what: "photo" });
  });

  app.delete("/photos/:id", async (c) => {
    const removed = await remove(c.get("userId"), PhotoId(c.req.param("id")));
    return removed.ok ? c.json({ ok: true }) : failed(c, removed.error);
  });

  return app;
}
