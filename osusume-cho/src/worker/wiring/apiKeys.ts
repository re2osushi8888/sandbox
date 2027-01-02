import { Hono } from "hono";
import { apiKeyRoutes } from "../http/apiKeys";
import type { AppEnv } from "../http/env";
import { d1ApiKeys } from "../io/d1ApiKeys";
import { newId, newToken, now } from "../io/system";
import { tokenHash } from "../io/tokenHash";
import { changeKey, issueKey, stopKey } from "../usecases/apiKeys";
import type { Outside } from "./outside";

export function wireApiKeys({ env }: Outside) {
  const keys = d1ApiKeys(env.DB);
  return new Hono<AppEnv>().route(
    "/api/owner/keys",
    apiKeyRoutes({ list: keys.list, issue: issueKey({ keys, newId, newToken, hash: tokenHash, now }), change: changeKey({ keys }), stop: stopKey({ keys }) }),
  );
}
