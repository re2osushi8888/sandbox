import { Hono } from "hono";
import type { Me } from "../../shared/types";
import { displayName } from "../domain/login";
import type { AccountsPort } from "../ports/login";
import type { removeAccount } from "../usecases/login";
import { onlyField, readBody } from "./body";
import type { AppEnv } from "./env";
import { failed } from "./failure";
import { deviceToken, dropSession } from "./session";

const parseName = onlyField("name", displayName, { kind: "empty", label: "名前" });

/** /api/owner/me */
export function accountRoutes({ find, rename, remove }: Pick<AccountsPort, "find" | "rename"> & { remove: ReturnType<typeof removeAccount> }) {
  const app = new Hono<AppEnv>();

  // 人が見つからないのは、ほかの端末で退会した直後だけ
  app.get("/", async (c) => {
    const account = await find(c.get("userId"));
    return account ? c.json<Me>(account, 200, { "Cache-Control": "no-store" }) : failed(c, { kind: "login_required" });
  });

  app.patch("/", async (c) => {
    const name = await readBody(c, parseName);
    if (!name.ok) return failed(c, name.error);
    await rename(c.get("userId"), name.value);
    const account = await find(c.get("userId"));
    return account ? c.json<Me>(account) : failed(c, { kind: "login_required" });
  });

  app.delete("/", async (c) => {
    await remove(c.get("userId"), deviceToken(c));
    dropSession(c);
    return c.json({ ok: true });
  });

  return app;
}
