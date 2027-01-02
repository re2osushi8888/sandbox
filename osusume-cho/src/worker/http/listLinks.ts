import { Hono } from "hono";
import type { ListLink as ListLinkJson, ListLinksResponse } from "../../shared/types";
import { ListId } from "../domain/ids";
import type { ListLink } from "../domain/listLink";
import type { ListLinksPort } from "../ports/listLinks";
import type { shareList, unshareList } from "../usecases/listLinks";
import type { AppEnv } from "./env";
import { failed } from "./failure";

const toLinkJson = ({ listId, token, createdAt }: ListLink): ListLinkJson => ({ listId, token, createdAt });

/** /api/owner のうち、/list-links と /lists/:id/link */
export function listLinkRoutes({ list, share, unshare }: {
  list: ListLinksPort["list"];
  share: ReturnType<typeof shareList>;
  unshare: ReturnType<typeof unshareList>;
}) {
  const app = new Hono<AppEnv>();

  app.get("/list-links", async (c) => {
    const links = await list(c.get("userId"));
    return c.json<ListLinksResponse>({ links: links.map(toLinkJson) });
  });

  app.put("/lists/:id/link", async (c) => {
    const shared = await share(c.get("userId"), ListId(c.req.param("id")));
    return shared.ok ? c.json(toLinkJson(shared.value)) : failed(c, shared.error);
  });

  app.delete("/lists/:id/link", async (c) => {
    const removed = await unshare(c.get("userId"), ListId(c.req.param("id")));
    return removed.ok ? c.json({ ok: true }) : failed(c, removed.error);
  });

  return app;
}
