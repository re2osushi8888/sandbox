import { Hono } from "hono";
import type { AuthOptions } from "../../shared/types";
import type { UserId } from "../domain/ids";
import type { SessionsPort } from "../ports/login";
import type { AppEnv } from "./env";
import { deviceToken, dropSession } from "./session";

/** /api/auth のうち、どのログイン方法でも使うもの */
export function loginRoutes({ signupOpen, claimable, googleReady, end }: {
  signupOpen: boolean;
  claimable: () => Promise<UserId | null>;
  /** そのアドレスで Google ログインを使えるか */
  googleReady: (url: string) => boolean;
  end: SessionsPort["end"];
}) {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => c.json<AuthOptions>({ google: googleReady(c.req.url), signup: signupOpen, claims: (await claimable()) !== null }));

  app.post("/logout", async (c) => {
    const token = deviceToken(c);
    if (token) await end(token);
    dropSession(c);
    return c.json({ ok: true });
  });

  return app;
}
