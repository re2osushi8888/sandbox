import { createMiddleware } from "hono/factory";
import type { AppEnv } from "./env";
import { failed } from "./failure";

export const isLocal = (env: Cloudflare.Env) => env.APP_ENV === "local";

/** APP_ENV が決まった値のときだけ開ける。設定を忘れてデプロイしても、何も公開されない（fail closed） */
export const knownEnvOnly = createMiddleware<AppEnv>(async (c, next) => {
  if (!isLocal(c.env) && c.env.APP_ENV !== "production") return failed(c, { kind: "forbidden" });
  await next();
});

/** MCP には、まだログインが無い。Mac の中だけで使う */
export const localOnly = createMiddleware<AppEnv>(async (c, next) => {
  if (!isLocal(c.env)) return failed(c, { kind: "forbidden" });
  await next();
});

/**
 * Origin が付いていて、このサーバーと同じでないリクエストを断る。
 * ほかのサイトのページから、ログイン中の人の Cookie や localhost の API を使われるのを止める
 */
export const sameOriginOnly = createMiddleware<AppEnv>(async (c, next) => {
  const origin = c.req.header("Origin");
  if (origin !== undefined && origin !== new URL(c.req.url).origin) {
    return failed(c, { kind: "forbidden" });
  }
  await next();
});
