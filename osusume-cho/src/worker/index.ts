import { Hono } from "hono";
import { auth } from "./auth";
import { knownEnvOnly, localOnly } from "./guard";
import { friends } from "./friends";
import { type AppEnv, type Fetcher, HttpError, notFound, sameOriginOnly } from "./http";
import { mcp } from "./mcp";
import { owner } from "./owner";
import { asking } from "./questions";
import { requireUser } from "./session";
import { spaced } from "./throttle";
import { me } from "./users";

/** fetcher は外への通信（Nominatim、Google マップのリンク、Google ログイン）。テストでは偽物を渡す */
export function createApp({ fetcher }: { fetcher: Fetcher }) {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    c.set("fetcher", fetcher);
    await next();
  });
  app.use("/api/*", knownEnvOnly);
  app.use("/mcp", localOnly);
  // 自分用の API と MCP は、ほかのサイトのページから叩かせない
  app.use("/api/auth/*", sameOriginOnly);
  app.use("/api/owner/*", sameOriginOnly);
  app.use("/mcp", sameOriginOnly);

  // 自分用の API は、ログインしている人だけ
  app.use("/api/owner/*", requireUser);

  app.route("/api/auth", auth);
  app.route("/api", friends);
  app.route("/api/owner/me", me);
  app.route("/api/owner", owner);
  app.route("/api/q", asking);
  app.route("/mcp", mcp);

  app.notFound(() => notFound());
  app.onError((error, c) => {
    if (error instanceof HttpError) return c.json({ error: error.message }, error.status);
    console.error(error);
    return c.json({ error: "サーバーでエラーが起きました。もう一度試してください" }, 500);
  });
  return app;
}

export default createApp({ fetcher: spaced(fetch) });
