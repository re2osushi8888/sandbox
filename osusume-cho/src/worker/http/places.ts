import { Hono } from "hono";
import type { CopyResponse, OwnerPlacesResponse } from "../../shared/types";
import { FriendToken, PlaceId } from "../domain/ids";
import { err, ok } from "../domain/result";
import { type Parser, text } from "../domain/values";
import type { PlacesPort } from "../ports/places";
import type { CopyRequest, copyPlace } from "../usecases/copies";
import type { addPlace, changePlace, removePlace } from "../usecases/places";
import { fieldsOf, readBody } from "./body";
import type { AppEnv } from "./env";
import { failed } from "./failure";
import { parseNewPlace, parsePlaceChange, toOwnerPlace } from "./placeJson";

const copyFields = fieldsOf({ token: text("リンク", 200), placeId: text("場所", 200) });
const parseCopy: Parser<CopyRequest> = (body) => {
  const fields = copyFields(body);
  if (!fields.ok) return fields;
  const { token, placeId } = fields.value;
  if (!token) return err({ kind: "unspecified", label: "リンク" });
  if (!placeId) return err({ kind: "unspecified", label: "場所" });
  return ok({ token: FriendToken(token), placeId: PlaceId(placeId) });
};

/** /api/owner/places */
export function placeRoutes({ list, add, copy, change, remove }: {
  list: PlacesPort["list"];
  add: ReturnType<typeof addPlace>;
  copy: ReturnType<typeof copyPlace>;
  change: ReturnType<typeof changePlace>;
  remove: ReturnType<typeof removePlace>;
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
    return changed.ok ? c.json(toOwnerPlace(changed.value)) : failed(c, changed.error);
  });

  app.delete("/:id", async (c) => {
    const removed = await remove(c.get("userId"), PlaceId(c.req.param("id")));
    return removed.ok ? c.json({ ok: true }) : failed(c, removed.error);
  });

  return app;
}
