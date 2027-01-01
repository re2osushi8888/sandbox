import { Hono } from "hono";
import type { ListsResponse } from "../../shared/types";
import { ListId, PlaceId } from "../domain/ids";
import { type ListChange, listName, type NewList } from "../domain/list";
import { err, ok } from "../domain/result";
import { idsOf, type Parser } from "../domain/values";
import type { ListsPort } from "../ports/lists";
import type { addList, changeList, chooseLists } from "../usecases/lists";
import { fieldsOf, onlyField, readBody } from "./body";
import type { AppEnv } from "./env";
import { failed } from "./failure";
import { toListJson } from "./listJson";

const listFields = fieldsOf({ name: listName, placeIds: idsOf(PlaceId) });
const parseNewList: Parser<Pick<NewList, "name" | "placeIds">> = (input) => {
  const fields = listFields(input);
  if (!fields.ok) return fields;
  const { name, placeIds = [] } = fields.value;
  return name ? ok({ name, placeIds }) : err({ kind: "empty", label: "リストの名前" });
};
const parseListChange: Parser<ListChange> = (input) => {
  const fields = listFields(input);
  return fields.ok && Object.keys(fields.value).length === 0 ? err({ kind: "no_changes" }) : fields;
};
const parseChoice = onlyField("listIds", idsOf(ListId), { kind: "unspecified", label: "リスト" });

/** /api/owner のうち、/lists と /places/:id/lists */
export function listRoutes({ list, add, change, remove, choose }: {
  list: ListsPort["list"];
  add: ReturnType<typeof addList>;
  change: ReturnType<typeof changeList>;
  remove: ListsPort["remove"];
  choose: ReturnType<typeof chooseLists>;
}) {
  const app = new Hono<AppEnv>();

  app.get("/lists", async (c) => {
    const lists = await list(c.get("userId"));
    return c.json<ListsResponse>({ lists: lists.map(toListJson) });
  });

  app.post("/lists", async (c) => {
    const input = await readBody(c, parseNewList);
    if (!input.ok) return failed(c, input.error);
    const added = await add(c.get("userId"), input.value);
    return added.ok ? c.json(toListJson(added.value), 201) : failed(c, added.error);
  });

  app.patch("/lists/:id", async (c) => {
    const input = await readBody(c, parseListChange);
    if (!input.ok) return failed(c, input.error);
    const changed = await change(c.get("userId"), ListId(c.req.param("id")), input.value);
    return changed.ok ? c.json(toListJson(changed.value)) : failed(c, changed.error);
  });

  app.delete("/lists/:id", async (c) => {
    const removed = await remove(c.get("userId"), ListId(c.req.param("id")));
    return removed === "removed" ? c.json({ ok: true }) : failed(c, { kind: "not_found", what: "list" });
  });

  app.put("/places/:id/lists", async (c) => {
    const listIds = await readBody(c, parseChoice);
    if (!listIds.ok) return failed(c, listIds.error);
    const chosen = await choose(c.get("userId"), PlaceId(c.req.param("id")), listIds.value);
    return chosen.ok ? c.json<ListsResponse>({ lists: chosen.value.map(toListJson) }) : failed(c, chosen.error);
  });

  return app;
}
