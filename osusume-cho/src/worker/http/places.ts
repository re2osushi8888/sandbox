import { Hono } from "hono";
import type { AiEntriesResponse, CopyResponse, OwnerPlacesResponse } from "../../shared/types";
import { FriendToken, ListToken, PlaceId, ListId } from "../domain/ids";
import { err, ok } from "../domain/result";
import { type Parser, text } from "../domain/values";
import type { PlacesPort } from "../ports/places";
import type { ProposalsPort } from "../ports/proposals";
import type { CopyRequest, copyPlace } from "../usecases/copies";
import type { addPlace, changePlace, removePlace, undoBatch } from "../usecases/places";
import { fieldsOf, readBody } from "./body";
import type { AppEnv } from "./env";
import { failed } from "./failure";
import { parseNewPlace, parsePlaceChange, toOwnerPlace } from "./placeJson";

// token は友達リンク、listToken はリストのリンク、savedListId は保存したリスト。どれか1つを送る
const copyFields = fieldsOf({ token: text("リンク", 200), listToken: text("リンク", 200), savedListId: text("リスト", 200), placeId: text("場所", 200) });
const parseCopy: Parser<CopyRequest> = (body) => {
  const fields = copyFields(body);
  if (!fields.ok) return fields;
  const { token, listToken, savedListId, placeId } = fields.value;
  if ([token, listToken, savedListId].filter(Boolean).length !== 1) return err({ kind: "unspecified", label: "リンク" });
  if (!placeId) return err({ kind: "unspecified", label: "場所" });
  const id = PlaceId(placeId);
  if (token) return ok({ token: FriendToken(token), placeId: id });
  return ok(listToken ? { listToken: ListToken(listToken), placeId: id } : { savedListId: ListId(savedListId!), placeId: id });
};

/** /api/owner/places */
export function placeRoutes({ list, add, copy, change, remove, confirm }: {
  list: PlacesPort["list"];
  add: ReturnType<typeof addPlace>;
  copy: ReturnType<typeof copyPlace>;
  change: ReturnType<typeof changePlace>;
  remove: ReturnType<typeof removePlace>;
  confirm: PlacesPort["confirm"];
}) {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    const places = await list(c.get("userId"));
    return c.json<OwnerPlacesResponse>({ places: places.map(toOwnerPlace) });
  });

  app.post("/", async (c) => {
    const input = await readBody(c, parseNewPlace);
    if (!input.ok) return failed(c, input.error);
    const added = await add(c.get("userId"), input.value);
    return added.ok ? c.json(toOwnerPlace(added.value), 201) : failed(c, added.error);
  });

  app.post("/copies", async (c) => {
    const input = await readBody(c, parseCopy);
    if (!input.ok) return failed(c, input.error);
    const copied = await copy(c.get("userId"), input.value);
    if (!copied.ok) return failed(c, copied.error);
    const { place, added } = copied.value;
    return c.json<CopyResponse>({ place: toOwnerPlace(place), added }, added ? 201 : 200);
  });

  app.patch("/:id", async (c) => {
    const input = await readBody(c, parsePlaceChange);
    if (!input.ok) return failed(c, input.error);
    const changed = await change(c.get("userId"), PlaceId(c.req.param("id")), input.value);
    if (!changed.ok) return failed(c, changed.error);
    // 持ち主が直した場所は、AI の印を外す
    await confirm(c.get("userId"), changed.value.id);
    return c.json(toOwnerPlace({ ...changed.value, ai: undefined }));
  });

  app.post("/:id/confirm", async (c) => {
    const done = await confirm(c.get("userId"), PlaceId(c.req.param("id")));
    return done === "confirmed" ? c.json({ ok: true }) : failed(c, { kind: "not_found", what: "place" });
  });

  app.delete("/:id", async (c) => {
    const removed = await remove(c.get("userId"), PlaceId(c.req.param("id")));
    return removed.ok ? c.json({ ok: true }) : failed(c, removed.error);
  });

  return app;
}

/** /api/owner の下の、AI が足したもの（まとめて取り消す・確認する、リストの確認待ち） */
export function aiReviewRoutes({ entries, accept, reject, confirmBatch, undo }: {
  entries: ProposalsPort["list"];
  accept: ProposalsPort["accept"];
  reject: ProposalsPort["reject"];
  confirmBatch: PlacesPort["confirmBatch"];
  undo: ReturnType<typeof undoBatch>;
}) {
  const app = new Hono<AppEnv>();

  app.get("/ai-entries", async (c) => c.json<AiEntriesResponse>(await entries(c.get("userId"))));

  app.post("/ai-batches/:batch/confirm", async (c) => {
    await confirmBatch(c.get("userId"), c.req.param("batch"));
    return c.json({ ok: true });
  });

  app.delete("/ai-batches/:batch", async (c) => c.json({ removed: await undo(c.get("userId"), c.req.param("batch")) }));

  app.put("/lists/:id/proposals/:place", async (c) => {
    const done = await accept(c.get("userId"), ListId(c.req.param("id")), PlaceId(c.req.param("place")));
    return done === "accepted" ? c.json({ ok: true }) : failed(c, { kind: "not_found", what: "place" });
  });

  app.delete("/lists/:id/proposals/:place", async (c) => {
    const done = await reject(c.get("userId"), ListId(c.req.param("id")), PlaceId(c.req.param("place")));
    return done === "rejected" ? c.json({ ok: true }) : failed(c, { kind: "not_found", what: "place" });
  });

  return app;
}
