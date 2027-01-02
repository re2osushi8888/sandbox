import { Hono } from "hono";
import type { ApiKeysResponse, NewApiKey } from "../../shared/types";
import { ApiKeyId, keyName } from "../domain/apiKey";
import { bool } from "../domain/values";
import type { ApiKeysPort } from "../ports/apiKeys";
import type { changeKey, issueKey, stopKey } from "../usecases/apiKeys";
import { onlyField, readBody } from "./body";
import type { AppEnv } from "./env";
import { failed } from "./failure";

const parseName = onlyField("name", keyName, { kind: "empty", label: "キーの名前" });
const parseCanEdit = onlyField("canEdit", bool, { kind: "no_changes" });

/** /api/owner/keys */
export function apiKeyRoutes({ list, issue, change, stop }: { list: ApiKeysPort["list"]; issue: ReturnType<typeof issueKey>; change: ReturnType<typeof changeKey>; stop: ReturnType<typeof stopKey> }) {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => c.json<ApiKeysResponse>({ keys: await list(c.get("userId")) }, 200, { "Cache-Control": "no-store" }));

  app.post("/", async (c) => {
    const name = await readBody(c, parseName);
    if (!name.ok) return failed(c, name.error);
    const issued = await issue(c.get("userId"), name.value);
    return issued.ok ? c.json<NewApiKey>(issued.value, 201, { "Cache-Control": "no-store" }) : failed(c, issued.error);
  });

  app.patch("/:id", async (c) => {
    const canEdit = await readBody(c, parseCanEdit);
    if (!canEdit.ok) return failed(c, canEdit.error);
    const changed = await change(c.get("userId"), ApiKeyId(c.req.param("id")), canEdit.value);
    return changed.ok ? c.json({ ok: true }) : failed(c, changed.error);
  });

  app.delete("/:id", async (c) => {
    const stopped = await stop(c.get("userId"), ApiKeyId(c.req.param("id")));
    return stopped.ok ? c.json({ ok: true }) : failed(c, stopped.error);
  });

  return app;
}
