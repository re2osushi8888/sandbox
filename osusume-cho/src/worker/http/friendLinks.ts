import { Hono } from "hono";
import type { FriendLink as FriendLinkJson, FriendsResponse } from "../../shared/types";
import { type FriendLink, LINK_ACTIONS, linkName } from "../domain/friendLink";
import { FriendId } from "../domain/ids";
import { oneOf } from "../domain/values";
import type { FriendLinksPort } from "../ports/friendLinks";
import type { addLink, changeLink } from "../usecases/friendLinks";
import { onlyField, readBody } from "./body";
import type { AppEnv } from "./env";
import { failed } from "./failure";

const parseNewLink = onlyField("name", linkName, { kind: "empty", label: "友達の名前" });
const parseAction = onlyField("action", oneOf("操作", LINK_ACTIONS), { kind: "unspecified", label: "操作" });

const toLinkJson = ({ id, name, token, createdAt, revokedAt }: FriendLink): FriendLinkJson => ({ id, name, token, createdAt, revokedAt });

/** /api/owner/friends */
export function friendLinkRoutes({ list, add, change }: {
  list: FriendLinksPort["list"];
  add: ReturnType<typeof addLink>;
  change: ReturnType<typeof changeLink>;
}) {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    const links = await list(c.get("userId"));
    return c.json<FriendsResponse>({ friends: links.map(toLinkJson) });
  });

  app.post("/", async (c) => {
    const name = await readBody(c, parseNewLink);
    if (!name.ok) return failed(c, name.error);
    return c.json(toLinkJson(await add(c.get("userId"), name.value)), 201);
  });

  app.patch("/:id", async (c) => {
    const action = await readBody(c, parseAction);
    if (!action.ok) return failed(c, action.error);
    const changed = await change(c.get("userId"), FriendId(c.req.param("id")), action.value);
    return changed.ok ? c.json(toLinkJson(changed.value)) : failed(c, changed.error);
  });

  return app;
}
