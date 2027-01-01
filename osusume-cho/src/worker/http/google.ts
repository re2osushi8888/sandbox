import { type Context, Hono } from "hono";
import type { GoogleSignInPort } from "../ports/google";
import type { NewToken } from "../ports/system";
import type { userOfGoogle } from "../usecases/google";
import { privateCookie } from "./cookie";
import type { AppEnv } from "./env";
import { deviceToken, type Enter } from "./session";

// ログインを始めたブラウザにだけ持たせ、戻ってきたときに照らし合わせる
const attemptCookie = privateCookie({ https: "__Host-osusume_oauth", http: "osusume_oauth", maxAge: 600 });

/** Google は、https か localhost にしか戻ってこられない。LAN のアドレスでは使えない */
export const canReturnTo = (url: string): boolean => {
  const { protocol, hostname } = new URL(url);
  return protocol === "https:" || hostname === "localhost";
};
const redirectUri = (c: Context) => `${new URL(c.req.url).origin}/api/auth/google/callback`;

/** /api/auth/google。画面ごと移ってくるので、失敗も JSON ではなく /?login=… へもどして知らせる */
export function googleRoutes({ google, userOf, enter, newToken }: {
  /** 設定が無ければ null */
  google: GoogleSignInPort | null;
  userOf: ReturnType<typeof userOfGoogle>;
  enter: Enter;
  newToken: NewToken;
}) {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    if (!google || !canReturnTo(c.req.url)) return c.redirect("/?login=unavailable");
    const attempt = { state: newToken(), nonce: newToken(), verifier: newToken() + newToken() };
    attemptCookie.give(c, [attempt.state, attempt.nonce, attempt.verifier].join("."));
    c.header("Cache-Control", "no-store");
    return c.redirect(await google.authorizeUrl(attempt, redirectUri(c)));
  });

  app.get("/callback", async (c) => {
    const [state, nonce, verifier] = attemptCookie.read(c)?.split(".") ?? [];
    attemptCookie.drop(c);
    c.header("Cache-Control", "no-store");
    if (!google || !canReturnTo(c.req.url) || !state || !nonce || !verifier || c.req.query("state") !== state) return c.redirect("/?login=failed");
    if (c.req.query("error") === "access_denied") return c.redirect("/?login=cancelled");
    const code = c.req.query("code");
    const profile = code ? await google.profile(code, { state, nonce, verifier }, redirectUri(c)) : null;
    if (!profile) return c.redirect("/?login=failed");

    const user = await userOf(profile, deviceToken(c));
    if (!user.ok) return c.redirect("/?login=closed");
    await enter(c, user.value);
    return c.redirect("/");
  });

  return app;
}
