import { Hono } from "hono";
import type { AppEnv } from "./http/env";
import { failed } from "./http/failure";
import { knownEnvOnly, sameOriginOnly } from "./http/guard";
import { spaced } from "./io/spaced";
import type { Fetcher } from "./ports/system";
import { wireApiKeys } from "./wiring/apiKeys";
import { wireBook } from "./wiring/book";
import { wireLogin } from "./wiring/login";
import type { Outside } from "./wiring/outside";
import { wirePhotos } from "./wiring/photos";
import { wirePlaces } from "./wiring/places";
import { wireQuestions } from "./wiring/questions";
import { wireSearch } from "./wiring/search";

/** 入口の守りを付けて、全部をつなぐ。io を usecase に、usecase を http に渡すのは wiring/。export は、経路の一覧をテストから見るため */
export function wire(outside: Outside) {
  const app = new Hono<AppEnv>();
  const login = wireLogin(outside);
  const search = wireSearch(outside);

  app.use("/api/*", knownEnvOnly);
  app.use("/mcp", knownEnvOnly);
  // 自分用の API と MCP は、ほかのサイトのページから叩かせない
  app.use("/api/auth/*", sameOriginOnly);
  app.use("/api/owner/*", sameOriginOnly);
  app.use("/mcp", sameOriginOnly);
  // 自分用の API と「友達からの見え方」は、ログインしている人だけ
  for (const path of ["/api/owner/*", "/api/book", "/api/photos/*"]) app.use(path, login.requireUser);

  app.route("/", wireApiKeys(outside));
  app.route("/", wirePlaces(outside));
  app.route("/", wireBook(outside));
  app.route("/", wirePhotos(outside));
  app.route("/", wireQuestions({ ...outside, searchPlaces: search.searchPlaces }));
  app.route("/", login.routes);
  app.route("/", search.routes);

  // 無い URL も、使えないリンクと同じ答えにする
  app.notFound((c) => failed(c, { kind: "dead_link" }));
  app.onError((error, c) => {
    console.error(error);
    return failed(c, { kind: "server_error" });
  });
  return app;
}

/** fetcher は外への通信（Nominatim、Google マップのリンク、Google ログイン）。テストでは偽物を渡す */
export function createApp({ fetcher }: { fetcher: Fetcher }) {
  // 組み立てには env が要る。Workers は同じ env を渡し続けるので、組み立ては1回で済む
  const wired = new WeakMap<Cloudflare.Env, ReturnType<typeof wire>>();
  const entry = new Hono<{ Bindings: Cloudflare.Env }>();
  return entry.all("*", ({ env, req }) => {
    const app = wired.get(env) ?? wire({ env, fetcher });
    wired.set(env, app);
    return app.fetch(req.raw, env);
  });
}

export default createApp({ fetcher: spaced(fetch) });
