// 契約テスト: 実装の形（ファイル分け・関数）が変わっても、外から見た振る舞いが変わらないことを確かめる。
// 1本の長いシナリオを HTTP と DB だけで流し、全リクエストの応答と最後の DB / R2 の状態を、
// 古い実装から作った snapshot と比べる。中の関数は import しない（createApp だけが入口）。
// アプリの経路に成功する要求が無いものがあれば失敗する。友達に見せない約束は、snapshot とは別に直接確かめる。
// snapshot を作り直すのは、振る舞いを意図して変えたときだけ（vitest run -u）。
import { env } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vitest";
import { BASE_TIME, brokenBucket, createHarness, type Opts, resetAll } from "./testing/harness";
import { makeJpeg } from "./testing/jpeg";

const DAY = 86_400_000;

// ---------------------------------------------------------------- 外への通信の偽物

const upstream: string[] = [];
const google: { next: { status: number; body?: unknown; throws?: boolean } } = { next: { status: 200, body: {} } };

const SHOP = {
  lat: "35.6595", lon: "139.7005", name: "テスト食堂", display_name: "テスト食堂, 宇田川町, 渋谷区, 東京都, 日本",
  address: { "ISO3166-2-lvl4": "JP-13", state: "東京都", city_district: "渋谷区", suburb: "宇田川町", quarter: "神南", house_number: "21" },
};
const json = (value: unknown, status = 200) => Response.json(value, { status });

async function fakeFetcher(...[input, init]: Parameters<typeof fetch>): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const note = init?.body instanceof URLSearchParams ? ` body=${[...init.body].map(([k, v]) => `${k}=${v}`).sort().join("&")}` : "";
  upstream.push(`${init?.method ?? "GET"} ${url.href}${note}`);

  if (url.host === "oauth2.googleapis.com") {
    if (google.next.throws) throw new Error("google is down");
    return json(google.next.body, google.next.status);
  }
  if (url.host === "nominatim.openstreetmap.org") {
    if (url.pathname === "/reverse") {
      if (url.searchParams.get("lat") === "0.0000") throw new Error("nominatim is down");
      const [lat, lon] = [url.searchParams.get("lat"), url.searchParams.get("lon")];
      return json({ lat, lon, name: "", display_name: "道玄坂, 渋谷区, 東京都, 日本", address: { state: "東京都", city_district: "渋谷区", suburb: "道玄坂" } });
    }
    const q = url.searchParams.get("q") ?? "";
    if (q.startsWith("落ちる")) throw new Error("nominatim is down");
    if (q.startsWith("503")) return json({}, 503);
    if (q.startsWith("配列でない")) return json({ not: "an array" });
    if (q.includes("テスト食堂")) {
      return json([
        SHOP,
        { lat: "abc", lon: "1", name: "座標が変" },
        { lat: "35.1", lon: "139.1", name: "", display_name: "" },
        { lat: "95", lon: "10", name: "範囲外" },
        { lat: "34.70", lon: "135.50", name: "大阪のお店", display_name: "大阪のお店, 大阪市", address: { state: "大阪府", city: "大阪市", suburb: "梅田" } },
      ]);
    }
    if (q.includes("ショートショップ")) return json([{ ...SHOP, name: "ショートショップ" }]);
    if (q.includes("宇田川町")) return json([{ lat: "35.66", lon: "139.70", name: "宇田川町", address: { state: "東京都", city_district: "渋谷区", suburb: "宇田川町" } }]);
    return json([]);
  }
  if (url.host === "maps.app.goo.gl") {
    const to = (location: string) => new Response(null, { status: 302, headers: { Location: location } });
    if (url.pathname === "/short") return to("https://www.google.com/maps/place/Short+Shop/@35.61,139.71,17z/data=!3d35.6111!4d139.7111");
    if (url.pathname === "/gate") return to("https://accounts.google.com/signin");
    if (url.pathname === "/loop") return to("https://maps.app.goo.gl/loop");
    if (url.pathname === "/down") throw new Error("google maps is down");
    return new Response(null, { status: 200 });
  }
  throw new Error(`想定外の外部通信: ${url.href}`);
}

const h = createHarness(fakeFetcher, upstream);
const { r } = h;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------- 部品

const PW_A = "correct horse";
const jpegOk = (n: number) => makeJpeg({ fill: [n, n + 1, n + 2, n + 3, n + 4] });

function claimsFor(nonce: string, over: Record<string, unknown> = {}) {
  return { iss: "https://accounts.google.com", aud: "test-client-id", sub: "sub-1", name: "Gさん", email: "g@example.test", picture: "https://pics.example/g.png", exp: Math.floor(Date.now() / 1000) + 3600, nonce, ...over };
}
const b64url = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const idToken = (claims: unknown) => `${b64url('{"alg":"none"}')}.${b64url(JSON.stringify(claims))}.sig`;

interface FlowOpts {
  claims?: Record<string, unknown>;
  token?: { status: number; body?: unknown; throws?: boolean };
  state?: string;
  query?: string;
  skipStart?: boolean;
  https?: boolean;
  appEnv?: string;
  base?: string;
  invite?: string;
}

/** Google ログインの一連（始める → 戻ってくる）。ブラウザの Cookie は actor ごとに持つ */
async function googleFlow(label: string, actor: string, o: FlowOpts = {}) {
  const common = { google: true, https: o.https, appEnv: o.appEnv, base: o.base };
  if (!o.skipStart) await r(`${label}: start`, actor, "GET", `/api/auth/google${o.invite === undefined ? "" : `?invite=${o.invite}`}`, common);
  const attempt = h.cookieValue(actor, o.https ? "__Host-osusume_oauth" : "osusume_oauth") ?? "";
  const [state = "", nonce = ""] = attempt.split(".");
  google.next = o.token ?? { status: 200, body: { id_token: idToken(claimsFor(nonce, o.claims)) } };
  const q = new URLSearchParams({ state: o.state ?? state, code: "auth-code", ...(o.query ? Object.fromEntries(new URLSearchParams(o.query)) : {}) });
  if (o.query === "") q.delete("code");
  return r(`${label}: callback`, actor, "GET", `/api/auth/google/callback?${q}`, common);
}

// ---------------------------------------------------------------- シナリオ

it("one long scenario: every route, every message", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(BASE_TIME);
  vi.spyOn(console, "error").mockImplementation(() => {});
  await resetAll();
  const out: string[] = [];

  // ===== 0. まっさらな帳面で、Google が「持ち主のいない帳面」を引き取る
  await r("auth options, fresh book", null, "GET", "/api/auth");
  await googleFlow("google claims the local book", "G0");
  await r("me after claim", "G0", "GET", "/api/owner/me");
  await r("auth options after claim", null, "GET", "/api/auth");
  await googleFlow("second google account signs up", "G0b", { claims: { sub: "sub-0b", name: "   ", email: null, picture: "http://insecure.example/p.png" } });
  await r("me of second google user (empty name, no picture)", "G0b", "GET", "/api/owner/me");
  out.push(await h.dumpTables("after google claim"));
  await resetAll();

  // ===== 1. ログインなし・Origin・APP_ENV
  await r("no login: places", null, "GET", "/api/owner/places");
  await r("no login: me", null, "GET", "/api/owner/me");
  await r("no login: post place", null, "POST", "/api/owner/places", { json: {} });
  await r("no login: friend book preview", null, "GET", "/api/book");
  await r("no login: photo preview", null, "GET", "/api/photos/nothing");
  await r("no login: password change", null, "PUT", "/api/auth/password", { json: { password: "whatever-long" } });
  // 持ち主用の経路は、どれもログインなしでは 401
  for (const [method, path] of [
    ["PATCH", "/api/owner/me"], ["DELETE", "/api/owner/me"], ["PATCH", "/api/owner/places/x"], ["DELETE", "/api/owner/places/x"],
    ["GET", "/api/owner/lists"], ["POST", "/api/owner/lists"], ["PATCH", "/api/owner/lists/x"], ["DELETE", "/api/owner/lists/x"],
    ["PUT", "/api/owner/places/x/lists"], ["POST", "/api/owner/places/x/photos"], ["PUT", "/api/owner/photos/x/small"],
    ["GET", "/api/owner/photos/x"], ["GET", "/api/owner/photo-usage"], ["DELETE", "/api/owner/photos/x"], ["GET", "/api/owner/search?q=x"], ["GET", "/api/owner/locate?lat=1&lon=1"],
    ["GET", "/api/owner/friends"], ["POST", "/api/owner/friends"], ["PATCH", "/api/owner/friends/x"],
    ["GET", "/api/owner/questions"], ["POST", "/api/owner/questions"], ["PATCH", "/api/owner/questions/x"],
  ] as const) {
    await r("no login: owner route", null, method, path);
  }
  await r("unknown api path", null, "GET", "/api/nope");
  await r("unknown api path, logged in", null, "GET", "/api/owner/nope");
  await r("not an api path", null, "GET", "/somewhere");
  await r("foreign origin: login", null, "POST", "/api/auth/password/login", { json: { id: "x", password: "y" }, headers: { Origin: "https://evil.example" } });
  await r("foreign origin: signup", null, "POST", "/api/auth/password/signup", { json: { id: "abc", password: "12345678" }, headers: { Origin: "https://evil.example" } });
  await r("foreign origin: logout", null, "POST", "/api/auth/logout", { headers: { Origin: "https://evil.example" } });
  await r("foreign origin: null origin", null, "POST", "/api/auth/logout", { headers: { Origin: "null" } });
  await r("foreign origin: owner api (no login yet)", null, "GET", "/api/owner/places", { headers: { Origin: "https://evil.example" } });
  await r("foreign origin: mcp", null, "POST", "/mcp", { json: { jsonrpc: "2.0", id: 1, method: "ping" }, headers: { Origin: "https://evil.example" } });
  await r("foreign origin does not block public friend routes", null, "GET", "/api/q/unknown-token", { headers: { Origin: "https://evil.example" } });
  await r("same origin is fine", null, "POST", "/api/auth/logout", { headers: { Origin: "http://localhost" } });
  for (const appEnv of [null, "staging", ""]) {
    await r("APP_ENV closed: auth options", null, "GET", "/api/auth", { appEnv });
    await r("APP_ENV closed: owner", null, "GET", "/api/owner/places", { appEnv });
    await r("APP_ENV closed: question", null, "GET", "/api/q/some-token", { appEnv });
    await r("APP_ENV closed: friend book", null, "GET", "/api/b/some-token/book", { appEnv });
    await r("APP_ENV closed: mcp", null, "POST", "/mcp", { appEnv, json: { jsonrpc: "2.0", id: 1, method: "ping" } });
  }
  await r("APP_ENV closed: non-api path is not affected", null, "GET", "/somewhere", { appEnv: null });
  await r("production: auth options (signup closed)", null, "GET", "/api/auth", { appEnv: "production", https: true });
  await r("production: signup refused", null, "POST", "/api/auth/password/signup", { appEnv: "production", https: true, json: { id: "abc", password: "12345678" } });
  await r("production: signup refused before reading the body", null, "POST", "/api/auth/password/signup", { appEnv: "production", https: true, raw: "not json", type: "text/plain" });
  await r("production: mcp without a key", null, "POST", "/mcp", { appEnv: "production", https: true, json: { jsonrpc: "2.0", id: 1, method: "ping" } });
  await r("production: no login", null, "GET", "/api/owner/places", { appEnv: "production", https: true });
  await r("production: unknown question", null, "GET", "/api/q/nothing-here", { appEnv: "production", https: true });

  // ===== 2. 登録
  const signup = (label: string, body: unknown, o = {}) => r(label, null, "POST", "/api/auth/password/signup", { json: body, ...o });
  await r("signup: wrong content type", null, "POST", "/api/auth/password/signup", { raw: '{"id":"abcd"}', type: "text/plain" });
  await r("signup: no content type", null, "POST", "/api/auth/password/signup", { raw: '{"id":"abcd"}' });
  await r("signup: broken json", null, "POST", "/api/auth/password/signup", { raw: "{not json", type: "application/json" });
  await r("signup: invalid utf-8", null, "POST", "/api/auth/password/signup", { raw: new Uint8Array([0x7b, 0xff, 0x7d]), type: "application/json" });
  await r("signup: too big", null, "POST", "/api/auth/password/signup", { raw: JSON.stringify({ id: "a".repeat(70_000) }), type: "application/json" });
  await signup("signup: array body", []);
  await signup("signup: string body", "text");
  await signup("signup: null body", null);
  await signup("signup: empty object", {});
  await signup("signup: id only", { id: "alice_01" });
  await signup("signup: password only", { password: "12345678" });
  await signup("signup: id too short", { id: "ab", password: "12345678" });
  await signup("signup: id bad characters", { id: "bad id!", password: "12345678" });
  await signup("signup: id not a string", { id: 123, password: "12345678" });
  await signup("signup: password short", { id: "alice_01", password: "short" });
  await signup("signup: password too long", { id: "alice_01", password: "p".repeat(201) });
  await signup("signup: password not a string", { id: "alice_01", password: 12345678 });
  await signup("signup: unknown field", { id: "alice_01", password: PW_A, extra: 1 });
  await r("signup: alice (claims the local book), charset in content type", "A", "POST", "/api/auth/password/signup", { json: { id: "Alice_01", password: PW_A }, type: "application/json; charset=utf-8", headers: { Origin: "http://localhost" } });
  await r("me", "A", "GET", "/api/owner/me");
  await r("auth options after signup", "A", "GET", "/api/auth");
  await r("signup: id already used", null, "POST", "/api/auth/password/signup", { json: { id: "ALICE_01", password: "another-password" } });
  await r("signup: bob (new person, own book)", "B", "POST", "/api/auth/password/signup", { json: { id: "bob.smith", password: "bob-password-1" } });
  await r("me of bob", "B", "GET", "/api/owner/me");

  // ===== 3. ログイン・失敗・回数制限
  const login = (label: string, actor: string | null, body: unknown, o = {}) => r(label, actor, "POST", "/api/auth/password/login", { json: body, ...o });
  await login("login: empty", null, {});
  await login("login: id only", null, { id: "alice_01" });
  await login("login: password not a string", null, { id: "alice_01", password: 5 });
  await login("login: password too long", null, { id: "alice_01", password: "p".repeat(201) });
  await login("login: unknown field", null, { id: "alice_01", password: PW_A, x: 1 });
  await login("login: unknown id", null, { id: "nobody", password: "whatever-long" });
  await login("login: wrong password", null, { id: "alice_01", password: "wrong password" });
  await login("login: full-width id and spaces are normalised", "A2", { id: "　ＡＬＩＣＥ_０１ ", password: PW_A });
  await r("me via second session", "A2", "GET", "/api/owner/me");
  // 直前の成功で回数は消えている。ここから10回までは 400、11回目から 429
  for (let i = 1; i <= 10; i++) await login(`login: wrong password #${i} since the last success`, null, { id: "alice_01", password: `wrong-${i}` });
  expect((await login("login: rate limited (11th try)", null, { id: "alice_01", password: "wrong-again" })).status).toBe(429);
  await login("login: rate limited even with the right password", null, { id: "alice_01", password: PW_A });
  await login("login: rate limit is per id", null, { id: "bob.smith", password: "wrong-for-bob" });
  vi.setSystemTime(Date.now() + 16 * 60_000);
  await login("login: allowed again after the window", "A3", { id: "alice_01", password: PW_A });
  await login("login: bob second session", "B2", { id: "bob.smith", password: "bob-password-1" });

  // ===== 4. パスワードの変更
  const change = (label: string, actor: string, body: unknown) => r(label, actor, "PUT", "/api/auth/password", { json: body });
  await change("password: empty", "B", {});
  await change("password: no new password", "B", { current: "bob-password-1" });
  await change("password: new password too short", "B", { current: "bob-password-1", password: "short" });
  await change("password: id cannot be changed", "B", { id: "other_id", current: "bob-password-1", password: "bob-password-2" });
  await change("password: current is not a string", "B", { current: 1, password: "bob-password-2" });
  await change("password: current missing", "B", { password: "bob-password-2" });
  await change("password: wrong current", "B", { current: "not-it-at-all", password: "bob-password-2" });
  await change("password: changed", "B", { current: "bob-password-1", password: "bob-password-2" });
  await r("password: other session is logged out", "B2", "GET", "/api/owner/me");
  await r("password: this session stays", "B", "GET", "/api/owner/me");
  await login("login: old password no longer works", null, { id: "bob.smith", password: "bob-password-1" });
  await login("login: new password works", "B2", { id: "bob.smith", password: "bob-password-2" });
  for (let i = 1; i <= 10; i++) await change(`password: wrong current #${i}`, "B2", { current: `nope-${i}`, password: "bob-password-3" });
  expect((await change("password: rate limited even with the right current", "B2", { current: "bob-password-2", password: "bob-password-3" })).status).toBe(429);
  vi.setSystemTime(Date.now() + 16 * 60_000);

  // ===== 5. ログアウトと名前
  await r("logout: second session", "B2", "POST", "/api/auth/logout");
  await r("logout: the session is really gone", null, "GET", "/api/owner/me", { cookie: `osusume_session=${h.cookieValue("B", "osusume_session")}x` });
  await r("logout: without a cookie", null, "POST", "/api/auth/logout");
  await r("logout: a garbage cookie", null, "POST", "/api/auth/logout", { cookie: "osusume_session=garbage" });
  await r("name: empty body", "A", "PATCH", "/api/owner/me", { json: {} });
  await r("name: not a string", "A", "PATCH", "/api/owner/me", { json: { name: 5 } });
  await r("name: blank", "A", "PATCH", "/api/owner/me", { json: { name: "   " } });
  await r("name: too long", "A", "PATCH", "/api/owner/me", { json: { name: "あ".repeat(21) } });
  await r("name: unknown field", "A", "PATCH", "/api/owner/me", { json: { name: "a", email: "x" } });
  await r("name: invisible characters are removed", "A", "PATCH", "/api/owner/me", { json: { name: " 山田\n太郎​ " } });
  await r("name: ok (exactly 20)", "A", "PATCH", "/api/owner/me", { json: { name: "あ".repeat(20) } });
  await r("name: set for alice", "A", "PATCH", "/api/owner/me", { json: { name: "アリス" } });
  await r("name: set for bob", "B", "PATCH", "/api/owner/me", { json: { name: "ボブ" } });
  await r("me: alice", "A", "GET", "/api/owner/me");

  // ===== 6. Google ログイン
  await r("google: auth options (not configured)", null, "GET", "/api/auth");
  await r("google: start when not configured", null, "GET", "/api/auth/google");
  await r("google: callback when not configured", null, "GET", "/api/auth/google/callback?state=a&code=b");
  await r("google: auth options (configured)", null, "GET", "/api/auth", { google: true });
  await r("google: auth options (lan address cannot be used)", null, "GET", "/api/auth", { google: true, base: "http://192.168.0.5" });
  await r("google: start on a lan address", null, "GET", "/api/auth/google", { google: true, base: "http://192.168.0.5" });
  await googleFlow("google: new person signs up", "G1");
  await r("google: me (no password yet)", "G1", "GET", "/api/owner/me");
  await googleFlow("google: same person again (profile refreshed)", "G1b", { claims: { email: "new@example.test", picture: "https://pics.example/new.png" } });
  await r("google: me after second login", "G1b", "GET", "/api/owner/me");
  await googleFlow("google: state mismatch", "Gx1", { state: "wrong-state" });
  await googleFlow("google: no attempt cookie", "Gx2", { skipStart: true });
  await googleFlow("google: user cancelled", "Gx3", { query: "error=access_denied" });
  await googleFlow("google: other error param next to a code is ignored", "Gx3b", { query: "error=server_error" });
  await googleFlow("google: no code", "Gx4", { query: "" });
  await googleFlow("google: token endpoint refuses", "Gx5", { token: { status: 400, body: { error: "invalid_grant" } } });
  await googleFlow("google: token endpoint unreachable", "Gx6", { token: { status: 200, throws: true } });
  await googleFlow("google: token response has no id_token", "Gx6b", { token: { status: 200, body: {} } });
  await googleFlow("google: wrong nonce", "Gx7", { claims: { nonce: "other" } });
  await googleFlow("google: wrong audience", "Gx8", { claims: { aud: "someone-else" } });
  await googleFlow("google: wrong issuer", "Gx9", { claims: { iss: "https://evil.example" } });
  await googleFlow("google: expired token", "Gx10", { claims: { exp: Math.floor(Date.now() / 1000) - 10 } });
  await googleFlow("google: no subject", "Gx11", { claims: { sub: "" } });
  await googleFlow("google: accepted issuer without scheme", "G3", { claims: { iss: "accounts.google.com", sub: "sub-3", name: "  名前\n改行  ".repeat(5), email: "three@example.test" } });
  await r("google: me (long name is cut)", "G3", "GET", "/api/owner/me");
  // ID とパスワードだけの人が、Google をつなぐ
  await login("bob: login for google linking", "B3", { id: "bob.smith", password: "bob-password-2" });
  await googleFlow("google: bob links his google account", "B3", { claims: { sub: "sub-bob", name: "Bob G", email: "bob@example.test" } });
  await r("google: bob is linked (name kept)", "B3", "GET", "/api/owner/me");
  await googleFlow("google: bob's google again, from a fresh browser", "B4", { claims: { sub: "sub-bob" } });
  await login("bob: second login for the odd case", "B5", { id: "bob.smith", password: "bob-password-2" });
  await googleFlow("google: already-linked person brings a different google account", "B5", { claims: { sub: "sub-other", name: "Other" } });
  await r("google: who is that session now", "B5", "GET", "/api/owner/me");
  await r("google: bob's own session survived", "B", "GET", "/api/owner/me");
  // Google だけの人が、ID とパスワードを決める
  await change("google-only person: no id", "G1", { password: "g-password-1" });
  await change("google-only person: no new password", "G1", { id: "gee_user" });
  await change("google-only person: bad id", "G1", { id: "!!", password: "g-password-1" });
  await change("google-only person: id already used", "G1", { id: "alice_01", password: "g-password-1" });
  await change("google-only person: sets id and password", "G1", { id: "gee_user", password: "g-password-1" });
  await r("google-only person: other sessions logged out", "G1b", "GET", "/api/owner/me");
  await r("google-only person: me now has a login id", "G1", "GET", "/api/owner/me");
  await login("google-only person: can log in with the password", "G1c", { id: "gee_user", password: "g-password-1" });
  // 公開後
  await r("production: auth options with google", null, "GET", "/api/auth", { appEnv: "production", https: true, google: true });
  await googleFlow("production: google, new person is refused", "P1", { appEnv: "production", https: true, claims: { sub: "sub-new-prod" } });
  await googleFlow("production: google, known person gets in", "P2", { appEnv: "production", https: true, claims: { sub: "sub-1" } });
  await r("production: me (secure host cookie)", "P2", "GET", "/api/owner/me", { appEnv: "production", https: true });
  await login("production: password login", "PA", { id: "alice_01", password: PW_A }, { appEnv: "production", https: true });
  await r("production: me as alice", "PA", "GET", "/api/owner/me", { appEnv: "production", https: true });
  await googleFlow("production: logged-in alice links google", "PA", { appEnv: "production", https: true, claims: { sub: "sub-alice", name: "Alice G" } });
  await r("production: alice after linking", "PA", "GET", "/api/owner/me", { appEnv: "production", https: true });
  await r("production: logout", "PA", "POST", "/api/auth/logout", { appEnv: "production", https: true });
  await r("production: logged out", "PA", "GET", "/api/owner/me", { appEnv: "production", https: true });
  await r("production: a local cookie is not accepted over https", null, "GET", "/api/owner/me", { appEnv: "production", https: true, cookie: `osusume_session=${h.cookieValue("A", "osusume_session")}` });

  // ===== 7. 場所
  const P = (label: string, actor: string, body: unknown) => r(label, actor, "POST", "/api/owner/places", { json: body });
  await r("places: empty", "A", "GET", "/api/owner/places");
  await P("place: empty body", "A", {});
  await P("place: no name", "A", { status: "want" });
  await P("place: no status", "A", { name: "店" });
  await P("place: bad status", "A", { status: "maybe", name: "店" });
  await P("place: blank name", "A", { status: "want", name: "  " });
  await P("place: name too long", "A", { status: "want", name: "店".repeat(101) });
  await P("place: name not a string", "A", { status: "want", name: 5 });
  await P("place: visibility cannot be given", "A", { status: "went", name: "店", visibility: "friends" });
  await P("place: unknown field", "A", { status: "want", name: "店", rating: 5 });
  await P("place: lat without lon", "A", { status: "want", name: "店", lat: 35 });
  await P("place: lat null, lon number", "A", { status: "want", name: "店", lat: null, lon: 139 });
  await P("place: lat out of range", "A", { status: "want", name: "店", lat: 91, lon: 139 });
  await P("place: lon out of range", "A", { status: "want", name: "店", lat: 35, lon: 181 });
  await P("place: lat is a string", "A", { status: "want", name: "店", lat: "35", lon: 139 });
  await P("place: google url not google", "A", { status: "want", name: "店", googleUrl: "https://example.com/x" });
  await P("place: google url http", "A", { status: "want", name: "店", googleUrl: "http://www.google.com/maps/x" });
  await P("place: google url with credentials", "A", { status: "want", name: "店", googleUrl: "https://user:pw@www.google.com/maps" });
  await P("place: google url garbage", "A", { status: "want", name: "店", googleUrl: "not a url" });
  await P("place: bad month", "A", { status: "went", name: "店", visitedMonth: "2026-13" });
  await P("place: tags not an object", "A", { status: "want", name: "店", tags: [] });
  await P("place: genre not an array", "A", { status: "want", name: "店", tags: { genre: "ラーメン" } });
  await P("place: tag too long", "A", { status: "want", name: "店", tags: { genre: ["あ".repeat(21)] } });
  await P("place: too many tags", "A", { status: "want", name: "店", tags: { scene: Array.from({ length: 11 }, (_, i) => `シーン${i}`) } });
  await P("place: unknown tag kind", "A", { status: "want", name: "店", tags: { mood: ["x"] } });
  await P("place: note too long", "A", { status: "want", name: "店", note: "あ".repeat(2001) });
  const p1 = (await P("place: want with coordinates and tags", "A", { status: "want", name: " 行きたいラーメン ", lat: 35.68, lon: 139.76, area: "神田", address: "東京都千代田区神田", note: "気になる", reason: "友達が言ってた", sourceName: "山田", tags: { genre: ["ラーメン", "ラーメン"], scene: ["ひとり"] } })).body.id;
  const p2 = (await P("place: want without coordinates", "A", { status: "want", name: "場所未定のカフェ" })).body.id;
  const p3 = (await P("place: went with google link", "A", { status: "went", name: "渋谷の定食屋", lat: 35.6595, lon: 139.7005, area: "渋谷", address: "東京都渋谷区宇田川町21", googleUrl: "https://www.google.com/maps/place/x/@35.6595,139.7005,17z", note: "うまい", visitedMonth: "2026-05", tags: { genre: ["定食"], scene: ["ひとり", "ランチ"] } })).body.id;
  const p4 = (await P("place: went, no coordinates, osaka", "A", { status: "went", name: "梅田の居酒屋 & 飲み屋", address: "大阪府大阪市北区梅田", area: "", sourceName: "" })).body.id;
  const p5 = (await P("place: went, kanda", "A", { status: "went", name: "神保町のカレー", lat: 35.695, lon: 139.757, area: "神保町", address: "東京都千代田区神田神保町", tags: { genre: ["カレー"] } })).body.id;
  const bp1 = (await P("place: bob's went place", "B", { status: "went", name: "ボブの店", lat: 35.0, lon: 135.0, address: "京都府京都市中京区", tags: { genre: ["和食"] } })).body.id;
  const bp2 = (await P("place: bob's want place", "B", { status: "want", name: "ボブの行きたい店" })).body.id;
  await r("places: alice's list", "A", "GET", "/api/owner/places");
  await r("places: bob's list", "B", "GET", "/api/owner/places");

  const patch = (label: string, actor: string, id: string, body: unknown) => r(label, actor, "PATCH", `/api/owner/places/${id}`, { json: body });
  await patch("patch: empty", "A", p1, {});
  await patch("patch: unknown field", "A", p1, { id: "x" });
  await patch("patch: blank name", "A", p1, { name: " " });
  await patch("patch: lat alone", "A", p1, { lat: 1 });
  await patch("patch: lon null, lat number", "A", p1, { lat: 1, lon: null });
  await patch("patch: bad visibility value", "A", p1, { visibility: "public" });
  await patch("patch: bad month", "A", p1, { visitedMonth: "May" });
  await patch("patch: bad google url", "A", p1, { googleUrl: "https://evil.example/" });
  await patch("patch: name and note", "A", p1, { name: "ラーメン二郎", note: "並んだ" });
  await patch("patch: clear coordinates", "A", p1, { lat: null, lon: null });
  await patch("patch: coordinates again, blank area becomes null", "A", p1, { lat: 35.7, lon: 139.7, area: "  ", address: "" });
  await patch("patch: genre tags replaced, scene kept", "A", p1, { tags: { genre: ["二郎系"] } });
  await patch("patch: scene tags cleared", "A", p1, { tags: { scene: [] } });
  await patch("patch: google url set and cleared", "A", p1, { googleUrl: "https://maps.app.goo.gl/abc" });
  await patch("patch: google url cleared", "A", p1, { googleUrl: null });
  await patch("patch: source name and reason", "A", p1, { sourceName: "佐藤", reason: "おすすめされた" });
  await patch("patch: want cannot be shared (visibility)", "A", p2, { visibility: "friends" });
  await patch("patch: want cannot be shared (status want + friends)", "A", p2, { status: "want", visibility: "friends" });
  await patch("patch: went and friends at once is refused", "A", p2, { status: "went", visibility: "friends" });
  await patch("patch: went with visibility private", "A", p2, { status: "went", visibility: "private" });
  await patch("patch: back to want", "A", p2, { status: "want" });
  await patch("patch: want again, same status", "A", p2, { status: "want" });
  await patch("patch: want to went (starts private)", "A", p1, { status: "went" });
  await patch("patch: went to went keeps the date", "A", p1, { status: "went", name: "ラーメン二郎（行った）" });
  await patch("patch: share with friends", "A", p1, { visibility: "friends" });
  await patch("patch: tags only on a shared place", "A", p1, { tags: { scene: ["デート"] } });
  await patch("patch: share p3", "A", p3, { visibility: "friends" });
  await patch("patch: share p5", "A", p5, { visibility: "friends" });
  await patch("patch: unknown place", "A", "no-such-place", { name: "x" });
  await patch("patch: bob tries alice's place", "B", p3, { name: "乗っ取り" });
  await patch("patch: bob tries alice's place, empty body still checks the body first", "B", p3, {});

  // ===== 8. リスト
  const L = (label: string, actor: string, body: unknown) => r(label, actor, "POST", "/api/owner/lists", { json: body });
  await r("lists: empty", "A", "GET", "/api/owner/lists");
  await L("list: empty body", "A", {});
  await L("list: blank name", "A", { name: " " });
  await L("list: name too long", "A", { name: "あ".repeat(41) });
  await L("list: placeIds not an array", "A", { name: "東京", placeIds: "x" });
  await L("list: placeIds not strings", "A", { name: "東京", placeIds: [1] });
  await L("list: too many ids", "A", { name: "東京", placeIds: Array.from({ length: 501 }, (_, i) => `id-${i}`) });
  await L("list: unknown field", "A", { name: "東京", color: "red" });
  const l1 = (await L("list: create with places (unknown, other person's and duplicate ids are dropped)", "A", { name: "東京のお店", placeIds: [p5, p3, p2, "unknown-id", bp1, p3, p4] })).body.id;
  const l2 = (await L("list: create empty", "A", { name: "空のリスト" })).body.id;
  const bl1 = (await L("list: bob's list with alice's place id", "B", { name: "ボブのリスト", placeIds: [p3, bp1, bp2] })).body.id;
  await r("lists: alice", "A", "GET", "/api/owner/lists");
  await r("lists: bob", "B", "GET", "/api/owner/lists");
  const LP = (label: string, actor: string, id: string, body: unknown) => r(label, actor, "PATCH", `/api/owner/lists/${id}`, { json: body });
  await LP("list patch: empty", "A", l1, {});
  await LP("list patch: blank name", "A", l1, { name: "" });
  await LP("list patch: unknown list", "A", "no-such-list", { name: "x" });
  await LP("list patch: unknown list with an empty body", "A", "no-such-list", {});
  await LP("list patch: bob tries alice's list", "B", l1, { name: "乗っ取り" });
  await LP("list patch: rename only", "A", l1, { name: "東京・改" });
  await LP("list patch: reorder", "A", l1, { placeIds: [p3, p4, p5] });
  await LP("list patch: clear places", "A", l2, { placeIds: [] });
  await LP("list patch: rename and places", "A", l2, { name: "カレー", placeIds: [p5] });
  const PL = (label: string, actor: string, id: string, body: unknown) => r(label, actor, "PUT", `/api/owner/places/${id}/lists`, { json: body });
  await PL("place lists: no listIds", "A", p3, {});
  await PL("place lists: not an array", "A", p3, { listIds: "x" });
  await PL("place lists: unknown place", "A", "no-such-place", { listIds: [] });
  await PL("place lists: a want place can be listed", "A", p2, { listIds: [l1] });
  await PL("place lists: bob uses alice's place", "B", p3, { listIds: [bl1] });
  await PL("place lists: alice's place into bob's list is ignored", "A", p3, { listIds: [l1, l2, bl1, "nope"] });
  await PL("place lists: remove from all", "A", p4, { listIds: [] });
  await PL("place lists: add p4 back to the end", "A", p4, { listIds: [l1] });
  await r("lists: alice after edits", "A", "GET", "/api/owner/lists");
  // 行きたいに戻すと、リストから外れる
  await patch("patch: p4 back to want stays in its lists", "A", p4, { status: "want" });
  await r("lists: p4 left them", "A", "GET", "/api/owner/lists");
  await patch("patch: p4 went again", "A", p4, { status: "went" });
  const l3 = (await L("list: another list", "A", { name: "三つ目", placeIds: [p1] })).body.id;
  await r("list delete: unknown", "A", "DELETE", "/api/owner/lists/no-such-list");
  await r("list delete: bob tries alice's", "B", "DELETE", `/api/owner/lists/${l3}`);
  await r("list delete: ok", "A", "DELETE", `/api/owner/lists/${l3}`);
  await r("list delete: twice", "A", "DELETE", `/api/owner/lists/${l3}`);
  await r("lists: final", "A", "GET", "/api/owner/lists");

  // ===== 9. 写真
  const up = (label: string, actor: string, placeId: string, bytes: BodyInit, type: string | null = "image/jpeg", o = {}) =>
    r(label, actor, "POST", `/api/owner/places/${placeId}/photos`, { raw: bytes, type: type ?? undefined, ...o });
  await up("photo: unknown place", "A", "no-such-place", jpegOk(1));
  await up("photo: bob uploads to alice's place", "B", p3, jpegOk(1));
  await up("photo: not a jpeg content type", "A", p3, jpegOk(1), "image/png");
  await up("photo: no content type", "A", p3, jpegOk(1), null);
  await up("photo: content type with charset is fine", "A", p4, jpegOk(9), "IMAGE/JPEG; x=y");
  await up("photo: wrong magic bytes", "A", p3, new Uint8Array([1, 2, 3, 4, 5, 6]));
  await up("photo: empty", "A", p3, new Uint8Array());
  await up("photo: gps in exif", "A", p3, makeJpeg({ exif: "gps" }));
  await up("photo: gps in xmp", "A", p3, makeJpeg({ xmp: "<x:xmpmeta><exif:GPSLatitude>35</exif:GPSLatitude></x:xmpmeta>" }));
  await up("photo: xmp without gps", "A", p3, makeJpeg({ xmp: "<x:xmpmeta></x:xmpmeta>", fill: [7, 7, 7] }));
  await up("photo: truncated exif", "A", p3, new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x20, 0x45, 0x78]));
  await up("photo: never reaches image data", "A", p3, new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0]));
  await up("photo: bad exif byte order", "A", p3, new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x58, 0x58, 0, 42, 0, 0, 0, 8, 0xff, 0xd9]));
  await up("photo: orientation-only exif is fine", "A", p3, makeJpeg({ exif: "orientation-only", fill: [5, 5, 5, 5] }));
  await up("photo: over 5MB", "A", p3, new Uint8Array(5 * 1024 * 1024 + 1).fill(0xff));
  const ph1 = (await up("photo: first for p3 (position 0 or 1)", "A", p3, jpegOk(20))).body.id;
  const ph2 = (await up("photo: second for p3", "A", p3, jpegOk(30))).body.id;
  const ph3 = (await up("photo: for private p4", "A", p4, jpegOk(40))).body.id;
  const ph4 = (await up("photo: for shared p5", "A", p5, jpegOk(50))).body.id;
  const ph5 = (await up("photo: for want place p2", "A", p2, jpegOk(60))).body.id;
  const phb = (await up("photo: bob's", "B", bp1, jpegOk(70))).body.id;
  // 10枚まで
  const ph6 = (await up("photo: p1 #1", "A", p1, jpegOk(80))).body.id;
  for (let i = 2; i <= 10; i++) await up(`photo: p1 #${i}`, "A", p1, jpegOk(80 + i));
  await up("photo: p1 #11 is over the limit", "A", p1, jpegOk(99));
  await up("photo: limit is checked before the content type", "A", p1, jpegOk(99), "text/plain");
  await r("photos: usage", "A", "GET", "/api/owner/photo-usage");
  await r("photos: delete one of p1 frees a slot", "A", "DELETE", `/api/owner/photos/${ph6}`);
  await up("photo: p1 accepts one more", "A", p1, jpegOk(98));

  const small = (label: string, actor: string, id: string, bytes: BodyInit, type = "image/jpeg") =>
    r(label, actor, "PUT", `/api/owner/photos/${id}/small`, { raw: bytes, type });
  await small("small: unknown photo", "A", "no-such-photo", jpegOk(1));
  await small("small: bob's attempt on alice's photo", "B", ph1, jpegOk(1));
  await small("small: wrong content type", "A", ph1, jpegOk(1), "image/webp");
  await small("small: gps refused", "A", ph1, makeJpeg({ exif: "gps" }));
  await small("small: not a jpeg", "A", ph1, new Uint8Array([9, 9, 9, 9]));
  await small("small: over 300KB", "A", ph1, new Uint8Array(300 * 1024 + 1).fill(0xff));
  const ownerPhoto = (label: string, actor: string, id: string, q = "", o = {}) => r(label, actor, "GET", `/api/owner/photos/${id}${q}`, o);
  await ownerPhoto("photo get: full", "A", ph1);
  await ownerPhoto("photo get: small requested, none yet (falls back)", "A", ph1, "?size=small");
  await small("small: ok", "A", ph1, makeJpeg({ fill: [1, 1] }));
  await small("small: replaced (same key)", "A", ph1, makeJpeg({ fill: [2, 2, 2] }));
  await small("small: for p5's photo", "A", ph4, makeJpeg({ fill: [3] }));
  await small("small: for private photo", "A", ph3, makeJpeg({ fill: [4] }));
  await ownerPhoto("photo get: small", "A", ph1, "?size=small");
  await ownerPhoto("photo get: full is still the original", "A", ph1);
  await ownerPhoto("photo get: unknown size means full", "A", ph1, "?size=large");
  await ownerPhoto("photo get: unknown photo", "A", "no-such-photo");
  await ownerPhoto("photo get: bob asks for alice's photo", "B", ph1);
  await ownerPhoto("photo get: bob asks for alice's small photo", "B", ph1, "?size=small");
  await ownerPhoto("photo get: bob's own", "B", phb);
  await r("photo delete: bob tries alice's", "B", "DELETE", `/api/owner/photos/${ph2}`);
  await r("photo delete: unknown", "A", "DELETE", "/api/owner/photos/no-such-photo");
  // R2 の中身が欠けたとき
  const r2keys = async () => (await env.PHOTOS.list()).objects.map((o) => o.key);
  const smallKey = (await r2keys()).find((k) => k.endsWith("-s.jpg") && k.includes(p3));
  await env.PHOTOS.delete(smallKey!);
  await ownerPhoto("photo get: small object missing from R2 falls back to the original", "A", ph1, "?size=small");
  await env.PHOTOS.delete((await r2keys()).find((k) => k.includes(`${p2}/`))!);
  await ownerPhoto("photo get: original missing from R2", "A", ph5);
  await ownerPhoto("photo get: R2 failure is a 500", "A", ph1, "", { photos: brokenBucket("get") });
  await r("photo delete: R2 failure still succeeds (object is left behind)", "A", "DELETE", `/api/owner/photos/${ph5}`, { photos: brokenBucket("delete") });
  await r("photo delete: ok (both keys are removed)", "A", "DELETE", `/api/owner/photos/${ph4}`);
  await up("photo: p5 gets another", "A", p5, jpegOk(51));
  await r("places: with photos", "A", "GET", "/api/owner/places");

  // ===== 10. 友達リンク
  const F = (label: string, actor: string, body: unknown) => r(label, actor, "POST", "/api/owner/friends", { json: body });
  await r("friends: empty", "A", "GET", "/api/owner/friends");
  await F("friend: empty body", "A", {});
  await F("friend: blank name", "A", { name: " " });
  await F("friend: name too long", "A", { name: "あ".repeat(41) });
  await F("friend: unknown field", "A", { name: "ゆき", email: "x" });
  const f1 = (await F("friend: yuki", "A", { name: "ゆき" })).body;
  const f2 = (await F("friend: taro", "A", { name: "太郎" })).body;
  const bf1 = (await F("friend: bob's", "B", { name: "ボブの友達" })).body;
  await r("friends: alice", "A", "GET", "/api/owner/friends");
  await r("friends: bob", "B", "GET", "/api/owner/friends");
  const book = (label: string, token: string, path = "/book", o = {}) => r(label, null, "GET", `/api/b/${token}${path}`, o);
  await book("friend book: live link", f1.token);
  await book("friend book: bob's link shows bob's book", bf1.token);
  await book("friend book: unknown token", "unknown-token-value");
  await book("friend book: short token", "x");
  await book("friend book: no suffix", f1.token, "");
  await r("friend book: wrong method", null, "POST", `/api/b/${f1.token}/book`, { json: {} });
  await r("friend book: other path under a live token", null, "GET", `/api/b/${f1.token}/nothing`);
  await book("friend photo: shared place (cache headers)", f1.token, `/photos/${ph1}`);
  await book("friend photo: small", f1.token, `/photos/${ph1}?size=small`);
  await book("friend photo: shared place without a small version falls back", f1.token, `/photos/${(await r("lookup", "A", "GET", "/api/owner/places")).body.places.find((p) => p.id === p5)!.photoIds[0]}?size=small`);
  await book("friend photo: private place's photo", f1.token, `/photos/${ph3}`);
  await book("friend photo: want place's photo", f1.token, `/photos/${ph5}`);
  await book("friend photo: unknown photo", f1.token, "/photos/no-such-photo");
  await book("friend photo: someone else's photo through alice's link", f1.token, `/photos/${phb}`);
  await book("friend photo: alice's photo through bob's link", bf1.token, `/photos/${ph1}`);
  await book("friend photo: unknown token", "unknown-token-value", `/photos/${ph1}`);
  await r("preview: my own friend book", "A", "GET", "/api/book");
  await r("preview: bob's friend book", "B", "GET", "/api/book");
  await r("preview: photo of a shared place", "A", "GET", `/api/photos/${ph1}`);
  await r("preview: photo of a shared place, small", "A", "GET", `/api/photos/${ph1}?size=small`);
  await r("preview: photo of a private place is hidden", "A", "GET", `/api/photos/${ph3}`);
  await r("preview: bob asks for alice's photo", "B", "GET", `/api/photos/${ph1}`);
  const fp = (label: string, actor: string, id: string, body: unknown) => r(label, actor, "PATCH", `/api/owner/friends/${id}`, { json: body });
  await fp("friend patch: empty", "A", f1.id, {});
  await fp("friend patch: bad action", "A", f1.id, { action: "delete" });
  await fp("friend patch: action not a string", "A", f1.id, { action: 1 });
  await fp("friend patch: unknown field", "A", f1.id, { action: "revoke", name: "x" });
  await fp("friend patch: unknown friend", "A", "no-such-friend", { action: "revoke" });
  await fp("friend patch: bob tries to revoke alice's link", "B", f1.id, { action: "revoke" });
  await fp("friend patch: bob tries to reissue alice's link", "B", f1.id, { action: "reissue" });
  await book("friend book: still live after bob's attempts", f1.token);
  const revoked = (await fp("friend patch: revoke", "A", f1.id, { action: "revoke" })).body;
  await fp("friend patch: revoke again keeps the date", "A", f1.id, { action: "revoke" });
  await book("friend book: revoked link", f1.token);
  await book("friend photo: revoked link", f1.token, `/photos/${ph1}`);
  const reissued = (await fp("friend patch: reissue a revoked link (live again, new token)", "A", f1.id, { action: "reissue" })).body;
  await book("friend book: old token stays dead", revoked.token);
  await book("friend book: new token works", reissued.token);
  const reissued2 = (await fp("friend patch: reissue a live link", "A", f1.id, { action: "reissue" })).body;
  await book("friend book: replaced token is dead", reissued.token);
  await book("friend book: latest token", reissued2.token);
  await fp("friend patch: revoke taro", "A", f2.id, { action: "revoke" });
  await r("friends: alice after changes", "A", "GET", "/api/owner/friends");

  // ===== 11. 教えてリンク
  const QQ = (label: string, actor: string, body: unknown) => r(label, actor, "POST", "/api/owner/questions", { json: body });
  await r("questions: empty", "A", "GET", "/api/owner/questions");
  await QQ("question: empty body", "A", {});
  await QQ("question: blank", "A", { body: "  " });
  await QQ("question: too long", "A", { body: "あ".repeat(201) });
  await QQ("question: unknown field", "A", { body: "x", title: "y" });
  const q1 = (await QQ("question: alice asks", "A", { body: "おすすめのラーメン屋は？" })).body;
  const q2 = (await QQ("question: a second one", "A", { body: "デートに使えるお店は？" })).body;
  const bq = (await QQ("question: bob asks", "B", { body: "ボブの質問" })).body;
  await r("questions: alice", "A", "GET", "/api/owner/questions");
  await r("questions: bob", "B", "GET", "/api/owner/questions");
  const pub = (label: string, token: string, path = "", o: Opts & { method?: string } = {}) => r(label, null, o.method ?? "GET", `/api/q/${token}${path}`, o);
  await pub("asking: open question", q1.token);
  await pub("asking: unknown token", "no-such-question");
  await pub("asking: search without a query", q1.token, "/search");
  await pub("asking: search with a blank query", q1.token, "/search?q=%20%20");
  await pub("asking: search, upstream", q1.token, `/search?q=${encodeURIComponent("テスト食堂")}`);
  await pub("asking: search, cached", q1.token, `/search?q=${encodeURIComponent("テスト食堂")}`);
  await pub("asking: search unknown token", "no-such-question", `/search?q=abc`);
  await pub("asking: search too long a query", q1.token, `/search?q=${"あ".repeat(101)}`);
  await env.DB.prepare("UPDATE questions SET search_count = 58 WHERE token = ?").bind(q1.token).run();
  await pub("asking: search #59", q1.token, `/search?q=${encodeURIComponent("テスト食堂")}`);
  await pub("asking: search #60", q1.token, `/search?q=${encodeURIComponent("テスト食堂")}`);
  await pub("asking: search limit reached", q1.token, `/search?q=${encodeURIComponent("テスト食堂")}`);
  await pub("asking: question is still answerable after the search limit", q1.token);
  const ans = (label: string, token: string, body: unknown, o = {}) => pub(label, token, "/answers", { method: "POST", json: body, ...o });
  await ans("answer: unknown token", "no-such-question", { friendName: "太郎", name: "店" });
  await ans("answer: unknown token, bad body", "no-such-question", {});
  await r("answer: wrong content type", null, "POST", `/api/q/${q1.token}/answers`, { raw: "{}", type: "text/plain" });
  await ans("answer: empty", q1.token, {});
  await ans("answer: no shop name", q1.token, { friendName: "太郎" });
  await ans("answer: no friend name", q1.token, { name: "店" });
  await ans("answer: friend name too long", q1.token, { friendName: "あ".repeat(41), name: "店" });
  await ans("answer: comment too long", q1.token, { friendName: "太郎", name: "店", comment: "あ".repeat(2001) });
  await ans("answer: unknown field", q1.token, { friendName: "太郎", name: "店", note: "x" });
  await ans("answer: place is not an object", q1.token, { friendName: "太郎", name: "店", place: "渋谷" });
  await ans("answer: place without coordinates", q1.token, { friendName: "太郎", name: "店", place: { name: "x" } });
  await ans("answer: place with lat only", q1.token, { friendName: "太郎", name: "店", place: { lat: 35 } });
  await ans("answer: place lat out of range", q1.token, { friendName: "太郎", name: "店", place: { lat: 99, lon: 139 } });
  await ans("answer: place with unknown field", q1.token, { friendName: "太郎", name: "店", place: { lat: 35, lon: 139, zip: "1" } });
  await ans("answer: place with bad google url", q1.token, { friendName: "太郎", name: "店", place: { lat: 35, lon: 139, googleUrl: "https://evil.example/" } });
  await ans("answer: name only", q1.token, { friendName: "太郎", name: "  二郎  ", comment: "並ぶ" });
  await ans("answer: with a place (area follows alice's own name for it)", q1.token, { friendName: "花子", name: "テスト食堂", comment: "安い", place: { name: "テスト食堂", lat: 35.6595, lon: 139.7005, area: "宇田川町", address: "東京都渋谷区宇田川町21", googleUrl: "https://maps.app.goo.gl/xyz" } });
  await ans("answer: with a place, area unknown", q1.token, { friendName: "次郎", name: "遠い店", place: { lat: 43.06, lon: 141.35, area: null, address: "北海道札幌市中央区" } });
  await ans("answer: place null", q1.token, { friendName: "三郎", name: "どこか", place: null });
  await r("questions: answer counts", "A", "GET", "/api/owner/questions");
  await r("places: answers became want places", "A", "GET", "/api/owner/places");
  // 回答が20件でいっぱい
  for (let i = 1; i <= 20; i++) await ans(`answer: fill #${i}`, q2.token, { friendName: `友${i}`, name: `店${i}` });
  expect((await ans("answer: #21 is refused", q2.token, { friendName: "溢れた", name: "店" })).status).toBe(409);
  expect((await pub("asking: full question looks unknown", q2.token)).status).toBe(404);
  await pub("asking: full question search looks unknown", q2.token, "/search?q=abc");
  await r("questions: full one", "A", "GET", "/api/owner/questions");
  const QP = (label: string, actor: string, id: string, body: unknown) => r(label, actor, "PATCH", `/api/owner/questions/${id}`, { json: body });
  await QP("question patch: empty", "A", q1.id, {});
  await QP("question patch: bad action", "A", q1.id, { action: "reopen" });
  await QP("question patch: unknown id", "A", "no-such-question", { action: "close" });
  await QP("question patch: bob tries alice's", "B", q1.id, { action: "close" });
  await pub("asking: still open after bob's attempt", q1.token);
  await QP("question patch: close", "A", q1.id, { action: "close" });
  await QP("question patch: close again keeps the date", "A", q1.id, { action: "close" });
  await pub("asking: closed question", q1.token);
  await pub("asking: closed question search", q1.token, "/search?q=abc");
  await ans("answer: closed question", q1.token, { friendName: "遅れた", name: "店" });
  await ans("answer: closed question, bad body is not read", q1.token, {});
  // 期限切れ
  const q3 = (await QQ("question: to expire", "A", { body: "期限のある質問" })).body;
  await pub("asking: bob's question is open", bq.token);
  await ans("answer: to bob's question", bq.token, { friendName: "友", name: "ボブへの回答" });
  vi.setSystemTime(Date.now() + 14 * DAY - 5_000);
  await pub("asking: one moment before it expires", q3.token);
  vi.setSystemTime(Date.now() + 10_000);
  await pub("asking: expired question", q3.token);
  await ans("answer: expired question", q3.token, { friendName: "遅れた", name: "店" });
  await r("questions: after expiry", "A", "GET", "/api/owner/questions");

  // ===== 12. 検索と位置
  const search = (label: string, q: string, o = {}) => r(label, "A", "GET", `/api/owner/search?q=${q}`, o);
  await r("search: no query parameter", "A", "GET", "/api/owner/search");
  await search("search: blank", "%20");
  await search("search: too long", "あ".repeat(101));
  await search("search: exactly 100 characters is accepted", "あ".repeat(100));
  await search("search: a shop (upstream call, bad items dropped)", encodeURIComponent("テスト食堂"));
  await search("search: same words, cached", encodeURIComponent("テスト食堂"));
  await search("search: cache key is normalised (width, case, spaces)", encodeURIComponent("　テスト食堂 "));
  await search("search: another query with no hits", encodeURIComponent("存在しない店"));
  await search("search: no hits, cached", encodeURIComponent("存在しない店"));
  await search("search: upstream down", encodeURIComponent("落ちる店"));
  await search("search: upstream down is not cached", encodeURIComponent("落ちる店"));
  await search("search: upstream error status", encodeURIComponent("503エラー"));
  await search("search: upstream returns a non-array", encodeURIComponent("配列でない"));
  await r("search: bob can see alice's cache (shared)", "B", "GET", `/api/owner/search?q=${encodeURIComponent("テスト食堂")}`);
  await search("google link: not a google host", encodeURIComponent("https://example.com/maps"));
  await search("google link: http", encodeURIComponent("http://www.google.com/maps/place/x"));
  await search("google link: ftp scheme", encodeURIComponent("ftp://www.google.com/maps"));
  await search("google link: lookalike host", encodeURIComponent("https://www.google.com.evil.example/maps"));
  await search("google link: with a port", encodeURIComponent("https://www.google.com:8443/maps/place/x"));
  await search("google link: too long", encodeURIComponent(`https://www.google.com/maps/place/${"a".repeat(2000)}`));
  await search("google link: coordinates in the url (reverse lookup)", encodeURIComponent("https://www.google.com/maps/place/Coord+Shop/@35.66,139.70,17z/data=!3d35.6611!4d139.7011"));
  await search("google link: same again (reverse lookup cached)", encodeURIComponent("https://www.google.com/maps/place/Coord+Shop/@35.66,139.70,17z/data=!3d35.6611!4d139.7011"));
  await search("google link: coordinates only in q=", encodeURIComponent("https://www.google.com/maps?q=35.5,139.5"));
  await search("google link: reverse lookup fails, address is null", encodeURIComponent("https://www.google.com/maps/place/Zero/@0,0,17z/data=!3d0!4d0"));
  await search("google link: short link redirect", encodeURIComponent("https://maps.app.goo.gl/short"));
  await search("google link: redirect to a login page", encodeURIComponent("https://maps.app.goo.gl/gate"));
  await search("google link: redirect loop", encodeURIComponent("https://maps.app.goo.gl/loop"));
  await search("google link: no redirect, nothing to read", encodeURIComponent("https://maps.app.goo.gl/nothing"));
  await search("google link: redirect fetch fails", encodeURIComponent("https://maps.app.goo.gl/down"));
  await search("google link: name and address only (iphone share)", encodeURIComponent("https://www.google.com/maps/place/ショートショップ,+〒150-0042+東京都渋谷区宇田川町21-6"));
  await search("google link: name only, unknown to the search", encodeURIComponent("https://www.google.com/maps/place/どこにもない店"));
  await search("google link: a q= with name and address", encodeURIComponent("https://www.google.com/maps?q=存在しない店+東京都渋谷区宇田川町21-6"));
  await search("google link: a gate page host", encodeURIComponent("https://accounts.google.com/signin"));
  const loc = (label: string, q: string) => r(label, "A", "GET", `/api/owner/locate${q}`);
  await loc("locate: no parameters", "");
  await loc("locate: lat only", "?lat=35");
  await loc("locate: not numbers", "?lat=a&lon=b");
  await loc("locate: lat out of range", "?lat=91&lon=10");
  await loc("locate: lon out of range", "?lat=10&lon=181");
  await loc("locate: zero is accepted (the fake upstream is down there)", "?lat=0&lon=0");
  await loc("locate: ok", "?lat=35.66&lon=139.7");
  await loc("locate: cached (rounded to 4 digits)", "?lat=35.66001&lon=139.70001");
  await loc("locate: upstream down gives null, not an error", "?lat=0.00001&lon=1");

  // ===== 13. MCP（人ごとのキー）
  await r("keys: none yet", "A", "GET", "/api/owner/keys");
  await r("keys: no name", "A", "POST", "/api/owner/keys", { json: {} });
  const key = (await r("keys: issue", "A", "POST", "/api/owner/keys", { json: { name: "Claude" } })).body;
  const spare = (await r("keys: issue a second", "A", "POST", "/api/owner/keys", { json: { name: "予備" } })).body;
  await r("keys: bob cannot allow edits on alice's key", "B", "PATCH", `/api/owner/keys/${key.id}`, { json: { canEdit: true } });
  await r("keys: bob cannot stop alice's key", "B", "DELETE", `/api/owner/keys/${key.id}`);
  await r("keys: allow edits", "A", "PATCH", `/api/owner/keys/${key.id}`, { json: { canEdit: true } });
  await r("keys: stop the second", "A", "DELETE", `/api/owner/keys/${spare.id}`);
  await r("keys: list", "A", "GET", "/api/owner/keys");
  const auth = { Authorization: `Bearer ${key.token}` };
  await r("mcp: stopped key", null, "POST", "/mcp", { json: { jsonrpc: "2.0", id: 1, method: "ping" }, headers: { Authorization: `Bearer ${spare.token}` } });
  await r("mcp: a login cookie is not a key", "A", "POST", "/mcp", { json: { jsonrpc: "2.0", id: 1, method: "ping" } });
  const mcp = (label: string, body: unknown, o = {}) => r(label, null, "POST", "/mcp", { json: body, headers: auth, ...o });
  const call = (label: string, name: string, args?: unknown, id = 7) => mcp(label, { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
  await mcp("mcp: initialize", { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  await mcp("mcp: initialize, unknown version", { jsonrpc: "2.0", id: "a", method: "initialize", params: { protocolVersion: "1999-01-01" } });
  await mcp("mcp: initialize, no params", { jsonrpc: "2.0", id: 2, method: "initialize" });
  await mcp("mcp: notification gets no reply", { jsonrpc: "2.0", method: "notifications/initialized" });
  await mcp("mcp: response message gets no reply", { jsonrpc: "2.0", id: 3, result: {} });
  await mcp("mcp: ping", { jsonrpc: "2.0", id: 4, method: "ping" });
  await mcp("mcp: tools/list", { jsonrpc: "2.0", id: 5, method: "tools/list" });
  await mcp("mcp: unknown method", { jsonrpc: "2.0", id: 6, method: "resources/list" });
  await mcp("mcp: method is not a string", { jsonrpc: "2.0", id: 6, method: 5 });
  await mcp("mcp: batch", [{ jsonrpc: "2.0", id: 1, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 2, method: "tools/list" }]);
  await mcp("mcp: batch of only notifications", [{ jsonrpc: "2.0", method: "a" }]);
  await mcp("mcp: empty batch", []);
  await mcp("mcp: a string body", "hello");
  await mcp("mcp: null body", null);
  await mcp("mcp: array with a bad member", [null, 5, { jsonrpc: "2.0", id: 1, method: "ping" }]);
  await r("mcp: broken json", null, "POST", "/mcp", { raw: "{oops", type: "application/json", headers: auth });
  await r("mcp: wrong content type", null, "POST", "/mcp", { raw: "{}", type: "text/plain", headers: auth });
  await r("mcp: too big", null, "POST", "/mcp", { raw: JSON.stringify({ x: "a".repeat(70_000) }), type: "application/json", headers: auth });
  await r("mcp: GET is not allowed", null, "GET", "/mcp", { headers: auth });
  await r("mcp: DELETE is not allowed", null, "DELETE", "/mcp", { headers: auth });
  await r("mcp: PUT is not allowed", null, "PUT", "/mcp", { headers: auth });
  await call("mcp call: unknown tool", "drop_tables", {});
  await mcp("mcp call: no tool name", { jsonrpc: "2.0", id: 8, method: "tools/call", params: {} });
  await mcp("mcp call: no params", { jsonrpc: "2.0", id: 8, method: "tools/call" });
  await call("mcp call: list_places", "list_places");
  await call("mcp call: list_places untidied only", "list_places", { untidiedOnly: true });
  await call("mcp call: list_places bad argument", "list_places", { untidiedOnly: "yes" });
  await call("mcp call: list_places unknown argument", "list_places", { limit: 1 });
  await call("mcp call: list_places null arguments", "list_places", null);
  await call("mcp call: list_tags", "list_tags");
  await call("mcp call: list_tags with an argument", "list_tags", { kind: "genre" });
  await call("mcp call: search_place", "search_place", { query: "テスト食堂" });
  await call("mcp call: search_place blank", "search_place", { query: " " });
  await call("mcp call: search_place missing", "search_place", {});
  await call("mcp call: search_place no arguments at all", "search_place");
  await call("mcp call: search_place upstream down", "search_place", { query: "落ちる店" });
  await call("mcp call: search_place bad link", "search_place", { query: "https://example.com/x" });
  await call("mcp call: update_place no id", "update_place", { name: "x" });
  await call("mcp call: update_place blank id", "update_place", { id: "" });
  await call("mcp call: update_place nothing to change", "update_place", { id: p3 });
  await call("mcp call: update_place unknown place", "update_place", { id: "no-such-place", name: "x" });
  await call("mcp call: update_place bob's place", "update_place", { id: bp1, name: "乗っ取り" });
  await call("mcp call: update_place lat without lon", "update_place", { id: p3, lat: 1 });
  await call("mcp call: update_place note is not editable", "update_place", { id: p3, note: "x" });
  await call("mcp call: update_place status is not editable", "update_place", { id: p3, status: "want" });
  await call("mcp call: update_place bad google url", "update_place", { id: p3, googleUrl: "https://evil.example" });
  await call("mcp call: update_place ok", "update_place", { id: p3, name: "渋谷の定食屋（整理済み）", area: "渋谷", address: "東京都渋谷区宇田川町21", tags: { genre: ["定食", "和食"] } });
  await call("mcp call: update_place clears coordinates", "update_place", { id: p5, lat: null, lon: null });
  await call("mcp call: update_place arguments not an object", "update_place", "text");
  await call("mcp call: update_place no arguments", "update_place");
  await call("mcp call: list_tags after edits", "list_tags");
  await call("mcp call: list_places untidied after edits", "list_places", { untidiedOnly: true });

  // 1件ずつ別の呼び出しにする（同じ時刻の行は、id の乱数の順に並んで毎回変わるため）
  for (const name of ["AIの店1", "AIの店2"]) {
    await r("ai: add a place", null, "POST", "/mcp", { headers: auth, json: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "add_want_places", arguments: { places: [{ name }] } } } });
  }
  const aiList = (await r("ai: make a list", "A", "POST", "/api/owner/lists", { json: { name: "AIリスト", placeIds: [] } })).body;
  await r("ai: share the list", "A", "PUT", `/api/owner/lists/${aiList.id}/link`);
  const marked = (await r("ai: places carry the mark", "A", "GET", "/api/owner/places")).body.places.filter((p) => p.name.startsWith("AIの店")).sort((a, b) => a.name.localeCompare(b.name));
  await r("ai: addition to a shared list waits", null, "POST", "/mcp", { headers: auth, json: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "add_to_list", arguments: { listId: aiList.id, placeIds: marked.map((p) => p.id) } } } });
  await r("ai: entries", "A", "GET", "/api/owner/ai-entries");
  await r("ai: bob cannot accept", "B", "PUT", `/api/owner/lists/${aiList.id}/proposals/${marked[0]!.id}`);
  await r("ai: accept", "A", "PUT", `/api/owner/lists/${aiList.id}/proposals/${marked[0]!.id}`);
  await r("ai: reject", "A", "DELETE", `/api/owner/lists/${aiList.id}/proposals/${marked[1]!.id}`);
  await r("ai: confirm one", "A", "POST", `/api/owner/places/${marked[1]!.id}/confirm`);
  const batch = (marked[0] as unknown as { ai: { batch: string } }).ai.batch;
  await r("ai: confirm a batch", "A", "POST", `/api/owner/ai-batches/${batch}/confirm`);
  await r("ai: undo a confirmed batch removes nothing", "A", "DELETE", `/api/owner/ai-batches/${batch}`);

  // ===== 14. 500 と、時間が経ったあと
  await r("place delete: ok (R2 failure is swallowed)", "A", "DELETE", `/api/owner/places/${p2}`, { photos: brokenBucket("delete") });
  await r("places: after the delete", "A", "GET", "/api/owner/places");
  vi.setSystemTime(Date.now() + 20 * DAY);
  await r("session: 34 days in, alice's cookie is renewed", "A", "GET", "/api/owner/me");
  await search("cache: older than 30 days, fetched again", encodeURIComponent("テスト食堂"));
  expect(upstream.length).toBe(1);
  await r("session: the renewed cookie keeps working", "A", "GET", "/api/owner/places?renewed=1");
  await r("session: bob's cookie is renewed too", "B", "GET", "/api/owner/me");
  vi.setSystemTime(Date.now() + 29 * DAY);
  await search("cache: 29 days later it is still cached", encodeURIComponent("テスト食堂"));
  expect(upstream.length).toBe(0);
  vi.setSystemTime(Date.now() + 2 * DAY);
  await search("cache: 31 days later it is fetched again", encodeURIComponent("テスト食堂"));
  expect(upstream.length).toBe(1);
  await r("session: logged-out cookie is not renewed", null, "GET", "/api/owner/me", { cookie: "osusume_session=garbage" });
  await pub("asking: the closed question stays closed much later", q1.token);

  // ===== 15. 別の人の id を全ての持ち主用ルートで試す（最後に、まだ残っているもので）
  const theirPlace = p3;
  const theirPhoto = ph1;
  await r("foreign ids: places", "B", "GET", "/api/owner/places");
  await r("foreign ids: delete place", "B", "DELETE", `/api/owner/places/${theirPlace}`);
  await r("foreign ids: place lists", "B", "PUT", `/api/owner/places/${theirPlace}/lists`, { json: { listIds: [] } });
  await r("foreign ids: upload photo", "B", "POST", `/api/owner/places/${theirPlace}/photos`, { raw: jpegOk(1), type: "image/jpeg" });
  await r("foreign ids: put small photo", "B", "PUT", `/api/owner/photos/${theirPhoto}/small`, { raw: jpegOk(1), type: "image/jpeg" });
  await r("foreign ids: delete photo", "B", "DELETE", `/api/owner/photos/${theirPhoto}`);
  await r("foreign ids: delete list", "B", "DELETE", `/api/owner/lists/${l1}`);
  await r("foreign ids: lists", "B", "GET", "/api/owner/lists");
  await r("foreign ids: friends", "B", "GET", "/api/owner/friends");
  await r("foreign ids: questions", "B", "GET", "/api/owner/questions");
  await r("foreign ids: alice's places are intact", "A", "GET", "/api/owner/places");
  await r("foreign ids: alice's photo is intact", "A", "GET", `/api/owner/photos/${theirPhoto}`);

  // ===== 16. セッションの期限と退会
  vi.setSystemTime(Date.now() + 100 * DAY);
  await r("session: all sessions expired (alice)", "A", "GET", "/api/owner/me");
  await r("session: all sessions expired (bob)", "B", "GET", "/api/owner/places");
  await login("session: login clears expired sessions", "A", { id: "alice_01", password: PW_A });
  await login("session: bob logs in again", "B", { id: "bob.smith", password: "bob-password-2" });
  await r("book before bob leaves", "B", "GET", "/api/book");
  await r("account: delete is refused without login", null, "DELETE", "/api/owner/me");
  await r("account: bob's R2 objects exist", "B", "GET", `/api/owner/photos/${phb}`);
  await r("account: bob deletes his account", "B", "DELETE", "/api/owner/me");
  await r("account: bob's cookie is gone", "B", "GET", "/api/owner/me");
  await r("account: bob's friend link is dead", null, "GET", `/api/b/${bf1.token}/book`);
  await r("account: bob's question is dead", null, "GET", `/api/q/${bq.token}`);
  await r("account: bob cannot log in", null, "POST", "/api/auth/password/login", { json: { id: "bob.smith", password: "bob-password-2" } });
  await r("account: bob's id is free again", "B9", "POST", "/api/auth/password/signup", { json: { id: "bob.smith", password: "bob-password-9" } });
  await r("account: an expired google session", "G3", "GET", "/api/owner/me");
  await r("account: alice's data survived", "A", "GET", "/api/owner/places");
  await r("account: alice's lists survived", "A", "GET", "/api/owner/lists");
  await r("account: alice's friend book survived", "A", "GET", "/api/book");
  await googleFlow("account: a google-only person logs in again", "G3", { claims: { sub: "sub-3", email: "three@example.test" } });
  await r("account: the google-only person has no login id", "G3", "GET", "/api/owner/me");
  await r("account: the google-only person deletes the account", "G3", "DELETE", "/api/owner/me");
  await r("account: and is logged out", "G3", "GET", "/api/owner/me");

  const routes = h.uncoveredRoutes();
  expect(routes.all.length, "経路の一覧が読めている").toBeGreaterThan(0);

  out.unshift(h.records.join("\n\n"));
  out.push(`== routes (${routes.all.length}) ==\n${routes.all.join("\n")}`);
  out.push(await h.dumpTables("final"));
  out.push(await h.dumpR2("final"));
  out.push(`requests: ${h.records.length}`);

  // ===== 17. 友達の帳面の場所を、自分の「行きたい」に足す（B9 は、退会したあとに登録し直したボブ）。
  // 上の最後の状態と id の番号を変えないよう、応答はその後ろに続ける
  const beforeCopies = h.records.length;
  const copies = (label: string, actor: string | null, token: string) => r(label, actor, "GET", `/api/b/${token}/copies`);
  const copy = (label: string, actor: string | null, body: unknown, o: Opts = {}) => r(label, actor, "POST", "/api/owner/places/copies", { json: body, ...o });
  await copies("copies: not logged in is a plain 200", null, reissued2.token);
  await copies("copies: my own link", "A", reissued2.token);
  await copies("copies: a friend's link, nothing copied yet", "B9", reissued2.token);
  await copies("copies: dead link", "B9", reissued.token);
  await copies("copies: unknown link, not logged in", null, "unknown-token-value");
  await copy("copy: no login", null, { token: reissued2.token, placeId: p3 });
  await copy("copy: foreign origin", "B9", { token: reissued2.token, placeId: p3 }, { headers: { Origin: "https://evil.example" } });
  await copy("copy: empty body", "B9", {});
  await copy("copy: no place", "B9", { token: reissued2.token });
  await copy("copy: contents cannot be sent", "B9", { token: reissued2.token, placeId: p3, name: "別の名前" });
  await copy("copy: shared place (address is cut to the city, no photos)", "B9", { token: reissued2.token, placeId: p3 });
  await copy("copy: the same place again", "B9", { token: reissued2.token, placeId: p3 });
  await copy("copy: hidden place", "B9", { token: reissued2.token, placeId: p4 });
  await copy("copy: unknown place", "B9", { token: reissued2.token, placeId: "no-such-place" });
  await copy("copy: dead link", "B9", { token: reissued.token, placeId: p3 });
  await copy("copy: my own link", "A", { token: reissued2.token, placeId: p3 });
  await copies("copies: after adding", "B9", reissued2.token);
  await r("copy: it is in the viewer's book", "B9", "GET", "/api/owner/places");
  out.push(h.records.slice(beforeCopies).join("\n\n"));

  // ===== 18. 招待（公開したあとの登録）
  const beforeInvitations = h.records.length;
  const PROD = { appEnv: "production", https: true };
  const INV = "/api/owner/invitations";
  const invite = async (label: string, name = "") => (await r(label, "A", "POST", INV, { json: { name } })).body;
  const join = (label: string, token: string, id: string, actor: string | null = null) =>
    r(label, actor, "POST", `/api/auth/password/signup?invite=${token}`, { ...PROD, json: { id, password: "12345678" } });
  await r("invitations: no login", null, "GET", INV);
  await r("invitations: no login, post", null, "POST", INV, { json: { name: "x" } });
  await r("invitations: a normal person cannot list", "B9", "GET", INV);
  await r("invitations: a normal person cannot create", "B9", "POST", INV, { json: { name: "x" } });
  await r("invitations: a normal person cannot cancel", "B9", "DELETE", `${INV}/x`);
  await r("invitations: none yet", "A", "GET", INV);
  await r("invitations: no name field", "A", "POST", INV, { json: {} });
  await r("invitations: memo too long", "A", "POST", INV, { json: { name: "あ".repeat(41) } });
  await r("invitations: unknown field", "A", "POST", INV, { json: { name: "x", expiresAt: "2099-01-01" } });
  const inv1 = await invite("invitations: create with a memo", "サキ");
  const inv2 = await invite("invitations: create without a memo");
  await r("invitations: list (no token)", "A", "GET", INV);
  await r("join: a live link", null, "GET", `/api/join/${inv1.token}`, PROD);
  await r("join: unknown link", null, "GET", "/api/join/nope", PROD);
  await r("join: already logged in", "A", "GET", `/api/join/${inv1.token}`);
  await join("join: signup with an unknown link", "nope", "saki");
  await join("join: signup with an empty link", "", "saki");
  await join("join: id already used (the link survives)", inv1.token, "alice_01");
  await join("join: signup", inv1.token, "saki", "S");
  await r("join: me of the invited person", "S", "GET", "/api/owner/me", PROD);
  await r("join: the invited person cannot invite", "S", "POST", INV, { ...PROD, json: { name: "x" } });
  await r("join: a used link", null, "GET", `/api/join/${inv1.token}`, PROD);
  await join("join: signup with a used link", inv1.token, "taro");
  await r("invitations: a used one cannot be cancelled", "A", "DELETE", `${INV}/${inv1.id}`);
  await r("invitations: cancel", "A", "DELETE", `${INV}/${inv2.id}`);
  await r("invitations: cancel twice", "A", "DELETE", `${INV}/${inv2.id}`);
  await r("join: a cancelled link", null, "GET", `/api/join/${inv2.token}`, PROD);
  await join("join: signup with a cancelled link", inv2.token, "taro");
  const inv3 = await invite("invitations: create for google");
  await googleFlow("join: google", "I1", { ...PROD, invite: inv3.token, claims: { sub: "sub-invited", name: "招待さん" } });
  await r("join: me of the invited google person", "I1", "GET", "/api/owner/me", PROD);
  await googleFlow("join: google with a used link", "I2", { ...PROD, invite: inv3.token, claims: { sub: "sub-late" } });
  const inv4 = await invite("invitations: create one that expires");
  vi.setSystemTime(Date.now() + 7 * DAY);
  await r("join: an expired link", null, "GET", `/api/join/${inv4.token}`, PROD);
  await join("join: signup with an expired link", inv4.token, "taro");
  await r("invitations: list (used, expired)", "A", "GET", INV);
  out.push(h.records.slice(beforeInvitations).join("\n\n"));

  // ===== 19. 受け取った帳面（「友達」タブ）。ここも、前の番号を変えないよう後ろに続ける
  const beforeReceived = h.records.length;
  const RCV = "/api/owner/received";
  await login("received: log in again (alice)", "A", { id: "alice_01", password: PW_A });
  await login("received: log in the invited person", "S", { id: "saki", password: "12345678" });
  await r("received: no login", null, "GET", RCV);
  await r("received: no login, post", null, "POST", RCV, { json: { token: reissued2.token } });
  await r("received: foreign origin", "S", "POST", RCV, { json: { token: reissued2.token }, headers: { Origin: "https://evil.example" } });
  await r("received: empty body", "S", "POST", RCV, { json: {} });
  await r("received: dead link", "S", "POST", RCV, { json: { token: reissued.token } });
  await r("received: own link is not kept", "A", "POST", RCV, { json: { token: reissued2.token } });
  await r("received: own list stays empty", "A", "GET", RCV);
  await r("received: remember", "S", "POST", RCV, { json: { token: reissued2.token } });
  const got = ((await r("received: list", "S", "GET", RCV)).body as unknown as { books: { id: string; photoIds: string[] }[] }).books;
  await r("received: link", "S", "GET", `${RCV}/${got[0]!.id}/link`);
  await r("received: photo", "S", "GET", `${RCV}/${got[0]!.id}/photos/${got[0]!.photoIds[0] ?? ph1}?size=small`);
  await r("received: hidden or unknown photo", "S", "GET", `${RCV}/${got[0]!.id}/photos/no-such-photo`);
  await r("received: someone else's id", "A", "GET", `${RCV}/${got[0]!.id}/link`);
  await r("received: remove", "S", "DELETE", `${RCV}/${got[0]!.id}`);
  await r("received: removed", "S", "GET", RCV);
  out.push(h.records.slice(beforeReceived).join("\n\n"));

  // ===== 20. リスト1つのリンク（/l/:token）。ここも後ろに続ける
  const beforeListLinks = h.records.length;
  const mine = (await r("list link: alice's lists", "A", "GET", "/api/owner/lists")).body.lists as unknown as { id: string; placeIds: string[] }[];
  const listId = mine.find((l) => l.placeIds.includes(p3))!.id;
  const linkPath = `/api/owner/lists/${listId}/link`;
  await r("list link: no login", null, "PUT", linkPath);
  await r("list link: foreign origin", "A", "PUT", linkPath, { headers: { Origin: "https://evil.example" } });
  await r("list link: someone else's list", "S", "PUT", linkPath);
  await r("list link: unknown list", "A", "PUT", "/api/owner/lists/no-such-list/link");
  await r("list link: none yet", "A", "GET", "/api/owner/list-links");
  const made = (await r("list link: make", "A", "PUT", linkPath)).body;
  await r("list link: again gives the same one", "A", "PUT", linkPath);
  await r("list link: listed", "A", "GET", "/api/owner/list-links");
  await r("list link: book without login", null, "GET", `/api/l/${made.token}/book`);
  await r("list link: book in production", null, "GET", `/api/l/${made.token}/book`, { appEnv: "production", https: true });
  await r("list link: APP_ENV closed", null, "GET", `/api/l/${made.token}/book`, { appEnv: null });
  await r("list link: photo of another list", null, "GET", `/api/l/${made.token}/photos/no-such-photo`);
  const shownPhoto = (await r("list link: book again", null, "GET", `/api/l/${made.token}/book`)).body.places.flatMap((p) => p.photoIds)[0]!;
  await r("list link: photo", null, "GET", `/api/l/${made.token}/photos/${shownPhoto}`);
  await r("list link: copies without login", null, "GET", `/api/l/${made.token}/copies`);
  await r("list link: copies as a friend", "S", "GET", `/api/l/${made.token}/copies`);
  await copy("list link: copy", "S", { listToken: made.token, placeId: p3 });
  await copy("list link: copy with both tokens", "S", { listToken: made.token, token: reissued2.token, placeId: p3 });
  await r("list link: stop by someone else", "S", "DELETE", linkPath);
  await r("list link: stop", "A", "DELETE", linkPath);
  await r("list link: stop twice", "A", "DELETE", linkPath);
  await r("list link: stopped book", null, "GET", `/api/l/${made.token}/book`);
  await r("list link: stopped photo", null, "GET", `/api/l/${made.token}/photos/${shownPhoto}`);
  await copy("list link: copy from a stopped link", "S", { listToken: made.token, placeId: p3 });
  await r("list link: a new one has a new token", "A", "PUT", linkPath);
  out.push(h.records.slice(beforeListLinks).join("\n\n"));

  // ===== 21. 受け取ったリストの保存と、自分のメモ。ここも後ろに続ける
  const beforeSaved = h.records.length;
  const token = (await r("saved: the link to send", "A", "PUT", linkPath)).body.token;
  const savedPath = `/api/owner/saved/${listId}`;
  await r("saved: viewer without login", null, "GET", `/api/l/${token}/viewer`);
  await r("saved: viewer is the sender", "A", "GET", `/api/l/${token}/viewer`);
  await r("saved: save without login", null, "POST", "/api/owner/saved", { json: { token } });
  await r("saved: save, foreign origin", "S", "POST", "/api/owner/saved", { json: { token }, headers: { Origin: "https://evil.example" } });
  await r("saved: save my own list", "A", "POST", "/api/owner/saved", { json: { token } });
  await r("saved: save a dead link", "S", "POST", "/api/owner/saved", { json: { token: "no-such-token" } });
  await r("saved: save without a token", "S", "POST", "/api/owner/saved", { json: {} });
  await r("saved: save", "S", "POST", "/api/owner/saved", { json: { token } });
  await r("saved: save again", "S", "POST", "/api/owner/saved", { json: { token } });
  await r("saved: viewer after saving", "S", "GET", `/api/l/${token}/viewer`);
  await r("saved: list", "S", "GET", "/api/owner/saved");
  await r("saved: open", "S", "GET", savedPath);
  await r("saved: open someone else's", "A", "GET", savedPath);
  await r("saved: photo", "S", "GET", `${savedPath}/photos/${shownPhoto}`);
  await r("saved: unknown photo", "S", "GET", `${savedPath}/photos/no-such-photo`);
  await r("saved: list memo", "S", "PUT", `${savedPath}/memo`, { json: { memo: "春に行く" } });
  await r("saved: place memo", "S", "PUT", `${savedPath}/places/${p3}/memo`, { json: { memo: "窓ぎわ" } });
  await r("saved: memo on a place that is not there", "S", "PUT", `${savedPath}/places/no-such-place/memo`, { json: { memo: "x" } });
  await r("saved: memo too long", "S", "PUT", `${savedPath}/memo`, { json: { memo: "あ".repeat(2001) } });
  await r("saved: memo without the field", "S", "PUT", `${savedPath}/memo`, { json: {} });
  await copy("saved: copy with my memo", "S", { savedListId: listId, placeId: p3 });
  await r("saved: sender stops", "A", "DELETE", linkPath);
  await r("saved: list after stop", "S", "GET", "/api/owner/saved");
  await r("saved: only memos remain", "S", "GET", savedPath);
  await r("saved: photo after stop", "S", "GET", `${savedPath}/photos/${shownPhoto}`);
  await r("saved: writing after stop", "S", "PUT", `${savedPath}/memo`, { json: { memo: "書き足し" } });
  await r("saved: delete a memo after stop", "S", "PUT", `${savedPath}/places/${p3}/memo`, { json: { memo: "" } });
  await r("saved: remove", "S", "DELETE", savedPath);
  await r("saved: remove twice", "S", "DELETE", savedPath);
  out.push(h.records.slice(beforeSaved).join("\n\n"));

  // ===== 22. リストに付ける招待（URL に入れず X-Invitation で受け取る）。ここも後ろに続ける
  const beforeHeld = h.records.length;
  const inv5 = await invite("held invitation: create");
  const held = { ...PROD, headers: { "X-Invitation": inv5.token } };
  await r("held invitation: still live", null, "GET", "/api/join", held);
  await r("held invitation: none given", null, "GET", "/api/join", PROD);
  await r("held invitation: keep for google", null, "POST", "/api/auth/google/invitation", { ...held, google: true });
  out.push(h.records.slice(beforeHeld).join("\n\n"));

  // ===== 23. 送られたリンクの画面（最初の返事を入れた HTML）。ここも後ろに続ける
  const beforePages = h.records.length;
  const pageList = (await r("page: share a list", "A", "PUT", linkPath)).body;
  const pageFriend = (await r("page: friend", "A", "POST", "/api/owner/friends", { json: { name: "ページ" } })).body;
  for (const path of [`/l/${pageList.token}`, `/l/${pageList.token}/`, `/b/${pageFriend.token}`, `/b/${pageFriend.token}/`, "/l/no-such-token", "/b/no-such-token", "/l/no-such-token/more", "/b/no-such-token/more", "/l/", "/b/"]) await r("page: html", null, "GET", path);
  out.push(h.records.slice(beforePages).join("\n\n"));

  expect(h.uncoveredRoutes().missing, "契約に成功例が無い経路").toEqual([]);
  await expect(out.join("\n\n") + "\n").toMatchFileSnapshot("./__snapshots__/contract.snap.txt");

  // D1 の往復の数は情報として記録する（増えても失敗にはしない）。差があれば差分を表示する
  const rounds = `${h.d1Lines.join("\n")}\ntotal round trips: ${h.d1Lines.reduce((s, l) => s + Number(/round trips (\d+)/.exec(l)![1]), 0)}\n`;
  try {
    await expect(rounds).toMatchFileSnapshot("./__snapshots__/d1-rounds.snap.txt");
  } catch (error) {
    // oxlint-disable-next-line no-console -- 失敗にしない知らせ。console.error はこのテストの中で黙らせている
    console.warn(`[info] D1 round trips differ from the recorded ones (not a failure):\n${String((error as Error).message).slice(0, 6000)}`);
  }
}, 240_000);

// snapshot を作り直しても消えないように、公開の約束は値を直接確かめる
it("privacy: a friend never sees private places, want-to-go places, or other friends", async () => {
  await resetAll();
  const { r, cookieValue } = createHarness(fakeFetcher, upstream);
  const post = async (path: string, body: unknown) => (await r("privacy", "me", "POST", path, { json: body })).body;
  const patch = (id: string, body: unknown) => r("privacy", "me", "PATCH", `/api/owner/places/${id}`, { json: body });
  const photo = async (placeId: string, n: number) =>
    (await r("privacy", "me", "POST", `/api/owner/places/${placeId}/photos`, { raw: jpegOk(n), type: "image/jpeg" })).body.id as string;

  await post("/api/auth/password/signup", { id: "privacy_owner", password: PW_A });
  const place = async (name: string, status: "want" | "went") =>
    (await post("/api/owner/places", { status, name, note: `${name}-note`, reason: `${name}-reason`, sourceName: `${name}-source`, address: "東京都渋谷区神南1" })).id as string;
  const shared = await place("SHARED", "went");
  const hidden = await place("PRIVATE", "went");
  const want = await place("WANT", "want");
  expect((await patch(shared, { visibility: "friends" })).status).toBe(200);
  expect((await patch(want, { visibility: "friends" })).status).toBe(400);
  const photos = { shared: await photo(shared, 1), hidden: await photo(hidden, 2), want: await photo(want, 3) };
  await post("/api/owner/lists", { name: "mixed", placeIds: [hidden, shared, want] });
  await post("/api/owner/lists", { name: "PRIVATE-LIST", placeIds: [hidden] });
  const viewer = await post("/api/owner/friends", { name: "VIEWER-NAME" });
  const other = await post("/api/owner/friends", { name: "OTHER-FRIEND" });
  const question = await post("/api/owner/questions", { body: "SECRET-QUESTION" });
  await r("privacy", null, "POST", `/api/q/${question.token}/answers`, { json: { friendName: "ANSWERER", name: "ANSWERED-SHOP", comment: "ANSWER-COMMENT" } });
  const answered = (await r("privacy", "me", "GET", "/api/owner/places")).body.places.find((p) => p.name === "ANSWERED-SHOP")!.id;

  const secrets = [
    hidden, want, answered, photos.hidden, photos.want, "PRIVATE", "WANT", "ANSWER", "SECRET-QUESTION", question.token,
    "OTHER-FRIEND", other.token, other.id, "VIEWER-NAME", "SHARED-reason", "SHARED-source", "神南",
    "privacy_owner", cookieValue("me", "osusume_session")!,
  ];

  /** 友達リンクと「友達からの見え方」の両方で、見える場所がちょうど visible であること */
  async function friendSees(visible: string[]) {
    for (const [actor, path] of [[null, `/api/b/${viewer.token}/book`], ["me", "/api/book"]] as const) {
      const res = await r("privacy", actor, "GET", path);
      expect(res.status).toBe(200);
      expect(Object.keys(res.body).sort()).toEqual(["lists", "ownerName", "places"]);
      expect(res.body.places.map((p) => p.id)).toEqual(visible);
      expect(res.body.lists.map((l) => [l.name, l.placeIds])).toEqual(visible.length ? [["mixed", visible]] : []);
      for (const p of res.body.places) {
        expect(Object.keys(p).sort()).toEqual(["area", "city", "id", "lat", "lon", "mapsUrl", "name", "note", "photoIds", "pref", "tags", "visitedMonth"]);
      }
      for (const secret of secrets) expect(JSON.stringify(res.body), `${path} leaks ${secret}`).not.toContain(secret);
    }
    for (const [key, id] of Object.entries(photos)) {
      const expected = key === "shared" && visible.length ? 200 : 404;
      for (const size of ["", "?size=small"]) {
        expect((await r("privacy", null, "GET", `/api/b/${viewer.token}/photos/${id}${size}`)).status, `friend photo ${key}${size}`).toBe(expected);
        expect((await r("privacy", "me", "GET", `/api/photos/${id}${size}`)).status, `preview photo ${key}${size}`).toBe(expected);
      }
    }
  }

  await friendSees([shared]);
  // 友達のリンクでは、持ち主用の経路に入れない
  expect((await r("privacy", null, "GET", "/api/owner/places", { cookie: `osusume_session=${viewer.token}` })).status).toBe(401);
  expect((await r("privacy", null, "GET", "/api/owner/friends")).status).toBe(401);
  // 公開していた場所を「行きたい」に戻すと隠れ、「行った」に戻しても自分で公開するまで隠れたまま
  await patch(shared, { status: "want" });
  await friendSees([]);
  await patch(shared, { status: "went" });
  await friendSees([]);
  await patch(shared, { visibility: "friends" });
  expect((await r("privacy", null, "GET", `/api/b/${viewer.token}/book`)).body.places.map((p) => p.id)).toEqual([shared]);
  await patch(shared, { visibility: "private" });
  await friendSees([]);
});
