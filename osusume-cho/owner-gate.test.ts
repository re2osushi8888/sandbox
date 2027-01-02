import { describe, expect, it } from "vitest";
import { isKeyedMcp, isOpenToAnyone, isTrustedLocal } from "./owner-gate.ts";

describe("isTrustedLocal", () => {
  const local = { host: "localhost:5173" };

  it("この Mac の localhost から直接開いたときだけ鍵なしで通す", () => {
    expect(isTrustedLocal("127.0.0.1", local)).toBe(true);
    expect(isTrustedLocal("::1", { host: "localhost" })).toBe(true);
    expect(isTrustedLocal("::ffff:127.0.0.1", { host: "127.0.0.1:5173" })).toBe(true);
  });

  it("loopback でない接続は、Host が localhost でも通さない", () => {
    expect(isTrustedLocal("192.168.1.20", local)).toBe(false);
    expect(isTrustedLocal(undefined, local)).toBe(false);
  });

  it("トンネルやプロキシは loopback から来る。Host が違えば通さない", () => {
    expect(isTrustedLocal("127.0.0.1", { host: "abc.trycloudflare.com" })).toBe(false);
    expect(isTrustedLocal("127.0.0.1", { host: "localhost.evil.example" })).toBe(false);
    expect(isTrustedLocal("127.0.0.1", { host: "evil.example:5173" })).toBe(false);
    expect(isTrustedLocal("127.0.0.1", {})).toBe(false);
  });

  it.each(["x-forwarded-for", "x-forwarded-host", "x-real-ip", "forwarded", "cf-connecting-ip", "cf-ray"])("Host が localhost でも、%s があれば通さない", (name) => {
    expect(isTrustedLocal("127.0.0.1", { ...local, [name]: "203.0.113.7" })).toBe(false);
  });
});

describe("isOpenToAnyone", () => {
  it.each([
    "/",
    "/b/AbC123",
    "/q/AbC123",
    "/api/b/AbC123/book",
    "/api/b/AbC123/photos/p1",
    "/l/AbC123",
    "/api/l/AbC123/book",
    "/api/l/AbC123/photos/p1",
    "/api/q/AbC123",
    "/api/q/AbC123/answers",
    "/@vite/client",
    "/@react-refresh",
    "/src/client/main.tsx",
    "/src/client/styles.css?direct",
    "/src/shared/region.ts", // 画面が読む唯一の共有コード
    "/node_modules/.vite/deps/react.js?v=abc",
    "/icon.svg",
  ])("友達の画面に要る %s は開ける", (url) => {
    expect(isOpenToAnyone(url)).toBe(true);
  });

  it.each([
    "/api/owner/places",
    // テスト用のログインは、鍵の無い人（同じ Wi-Fi のほかの端末）には出さない
    "/api/auth/test",
    "/api/book",
    "/api/photos/p1",
    "/mcp",
    "/cdn-cgi/local/explorer/api",
    "/src/worker/index.ts",
    "/src/worker/index.ts?import",
    "/src/shared/types.ts",
    "/migrations/0001_init.sql",
    "/migrations",
    "/seed/seed.mjs",
    "/seed/photos/sensoji-1.jpg",
    "/src/worker/testing/helpers.ts",
    "/docs/design.md",
    "/package.json",
    "/wrangler.jsonc",
    "/vite.config.ts",
    "/owner-gate.ts",
    "/mise.toml",
    "/.dev.vars",
    "/.owner-key",
    "/README.md",
    "/@fs/Users/someone/project/src/worker/index.ts",
    "/b/",
    "/q",
  ])("%s は鍵がなければ開けない", (url) => {
    expect(isOpenToAnyone(url)).toBe(false);
  });

  it.each([
    "/src/client/../worker/index.ts",
    "/src/client/%2e%2e/worker/index.ts",
    "/src/client/%252e%252e/worker/index.ts",
    "/api/b/x/../owner/places",
    "/b//x",
    "/src/client\\..\\worker\\index.ts",
    "/SRC/worker/index.ts",
    "/b/%E0%A4%A",
    "/b/%2e%2e/%2e%2e/package.json",
  ])("読み方が分かれうる %s は断る", (url) => {
    expect(isOpenToAnyone(url)).toBe(false);
  });
});

describe("isKeyedMcp", () => {
  const key = "Bearer osu_0123456789abcdefghijklmnop";

  it("lets only /mcp with a key-shaped header through to the worker", () => {
    expect(isKeyedMcp("/mcp", key)).toBe(true);
    expect(isKeyedMcp("/mcp?x=1", key)).toBe(true);
    for (const url of ["/", "/mcp/", "/mcp/../src/worker/index.ts", "/api/owner/places", "/src/worker/index.ts?url=/mcp", "/%6dcp"]) expect(isKeyedMcp(url, key), url).toBe(false);
    for (const header of [undefined, "", "Bearer x", "Basic abc", "Bearer osu_short"]) expect(isKeyedMcp("/mcp", header), String(header)).toBe(false);
  });
});
