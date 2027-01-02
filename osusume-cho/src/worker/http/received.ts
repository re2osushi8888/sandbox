import { Hono } from "hono";
import type { ReceivedBooksResponse, ReceivedLinkResponse } from "../../shared/types";
import { FriendId, FriendToken, PhotoId } from "../domain/ids";
import type { ReceivedBook } from "../domain/receivedBook";
import { text } from "../domain/values";
import type { PhotoStoragePort } from "../ports/photos";
import type { ReceivedPort } from "../ports/received";
import type { listReceived, receivedLink, receivedPhoto, receiveLink } from "../usecases/received";
import { onlyField, readBody } from "./body";
import type { AppEnv } from "./env";
import { failed } from "./failure";
import { photoResponse } from "./photo";

const parseReceive = onlyField("token", text("リンク", 100, { min: 1 }), { kind: "unspecified", label: "リンク" });

const toJson = ({ linkId, name, places, added, photoIds }: ReceivedBook) => ({ id: linkId, name, places, added, photoIds: [...photoIds] });

// 止めたリンクの中身が、ブラウザに残らないようにする
const NO_STORE = { "Cache-Control": "no-store" };

/** /api/owner/received。受け取った帳面。どれも、ログインしている本人の分だけ */
export function receivedRoutes({ receive, list, find, findPhoto, remove, open }: {
  receive: ReturnType<typeof receiveLink>;
  list: ReturnType<typeof listReceived>;
  find: ReturnType<typeof receivedLink>;
  findPhoto: ReturnType<typeof receivedPhoto>;
  remove: ReceivedPort["removeSender"];
  open: PhotoStoragePort["open"];
}) {
  const app = new Hono<AppEnv>();
  const respond = photoResponse({ open });

  app.get("/", async (c) => c.json<ReceivedBooksResponse>({ books: (await list(c.get("userId"))).map(toJson) }, 200, NO_STORE));

  app.post("/", async (c) => {
    const token = await readBody(c, parseReceive);
    if (!token.ok) return failed(c, token.error);
    const saved = await receive(c.get("userId"), FriendToken(token.value));
    return saved.ok ? c.json({ ok: true }) : failed(c, saved.error);
  });

  /** 帳面を開くときだけ、トークンを返す（一覧には入れない。端末に残さないため） */
  app.get("/:id/link", async (c) => {
    const link = await find(c.get("userId"), FriendId(c.req.param("id")));
    return link.ok ? c.json<ReceivedLinkResponse>({ token: link.value.token }, 200, NO_STORE) : failed(c, link.error);
  });

  app.get("/:id/photos/:photo", async (c) => {
    const photo = await findPhoto(c.get("userId"), FriendId(c.req.param("id")), PhotoId(c.req.param("photo")));
    const response = photo && (await respond(photo, { cacheControl: "private, no-store", size: c.req.query("size") }));
    return response ?? failed(c, { kind: "dead_link" });
  });

  app.delete("/:id", async (c) => {
    await remove(c.get("userId"), FriendId(c.req.param("id")));
    return c.json({ ok: true });
  });

  return app;
}
