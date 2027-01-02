import { createMiddleware } from "hono/factory";
import type { AppEnv } from "./env";
import { failed } from "./failure";

export const isLocal = (env: Cloudflare.Env) => env.APP_ENV === "local";
/** パスワードなしで入れるテスト用のボタン。はっきり 1 にしたローカルだけ（書かなければ閉じたまま） */
export const testLoginOpen = (env: Cloudflare.Env) => isLocal(env) && env.TEST_LOGIN === "1";

/** APP_ENV が決まった値 */
export const isKnownEnv = (env: Cloudflare.Env) => isLocal(env) || env.APP_ENV === "production";

/** APP_ENV が決まった値のときだけ開ける。設定を忘れてデプロイしても、何も公開されない（fail closed） */
export const knownEnvOnly = createMiddleware<AppEnv>(async (c, next) => {
  if (!isKnownEnv(c.env)) return failed(c, { kind: "forbidden" });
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
