import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { Fetcher } from "../src/worker/http";
import { cookieOf, insertPhoto, insertPlace, jpegRequest, jsonOf, makeCall, makeJpeg, resetStorage, send } from "./helpers";

resetStorage();
const call = makeCall();
const other = makeCall(undefined, "other");
const anyone = makeCall(undefined, null);
const count = async (sql: string) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).first<{ n: number }>())!.n;

describe("ログインしていない人", () => {
  it("cannot use any of the owner's API, but friend links still open", async () => {
    await insertPlace({ id: "p", name: "ひみつ" });
    await insertPhoto("ph", "p", 0);
    const { token } = await jsonOf(await send(call, "POST", "/api/owner/friends", { name: "A" }));
    for (const path of ["/api/owner/me", "/api/owner/places", "/api/owner/lists", "/api/owner/photos/ph", "/api/owner/friends", "/api/owner/questions", "/api/owner/search?q=a", "/api/book", "/api/photos/ph"]) {
      const res = await anyone(path);
      expect(res.status, path).toBe(401);
      expect(await res.text()).toBe('{"error":"login_required"}');
    }
    expect((await anyone("/api/owner/me", { headers: { Cookie: "osusume_session=guess" } })).status).toBe(401);
    expect((await anyone(`/api/b/${token}/book`)).status).toBe(200);
    expect((await anyone(`/api/b/${token}/photos/ph`)).status).toBe(200);
  });

  it("is logged out when the session expires, and an active one is extended", async () => {
    const set = (days: number) => env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE user_id = 'owner'").bind(new Date(Date.now() + days * 86_400_000).toISOString()).run();
    expect((await call("/api/owner/me")).headers.get("Set-Cookie")).toBeNull();
    await set(10);
    expect((await call("/api/owner/me")).headers.get("Set-Cookie")).toContain("Max-Age=7776000");
    expect((await call("/api/owner/me")).headers.get("Set-Cookie")).toBeNull();
    await set(-1);
    expect((await call("/api/owner/me")).status).toBe(401);
  });
});

describe("ほかの人の帳面", () => {
  it("is never listed, read, changed or deleted", async () => {
    await insertPlace({ id: "p", name: "ひみつ" });
    await insertPhoto("ph", "p", 0);
    const list = await jsonOf(await send(call, "POST", "/api/owner/lists", { name: "ひみつのリスト", placeIds: ["p"] }));
    const friend = await jsonOf(await send(call, "POST", "/api/owner/friends", { name: "ひみつの友達" }));
    const question = await jsonOf(await send(call, "POST", "/api/owner/questions", { body: "ひみつの質問" }));
    const snapshot = async () => JSON.stringify(await Promise.all(["places", "lists", "friends", "questions"].map(async (r) => jsonOf(await call(`/api/owner/${r}`)))));
    const before = await snapshot();

    expect(await jsonOf(await other("/api/owner/places"))).toEqual({ places: [] });
    expect(await jsonOf(await other("/api/owner/lists"))).toEqual({ lists: [] });
    expect(await jsonOf(await other("/api/owner/friends"))).toEqual({ friends: [] });
    expect(await jsonOf(await other("/api/owner/questions"))).toEqual({ questions: [] });
    expect(await jsonOf(await other("/api/book"))).toEqual({ ownerName: "", places: [], lists: [] });

    const attempts: [string, string, unknown?][] = [
      ["PATCH", "/api/owner/places/p", { name: "乗っ取り" }],
      ["DELETE", "/api/owner/places/p"],
      ["PUT", "/api/owner/places/p/lists", { listIds: [] }],
      ["GET", "/api/owner/photos/ph"],
      ["GET", "/api/photos/ph"],
      ["DELETE", "/api/owner/photos/ph"],
      ["PATCH", `/api/owner/lists/${list.id}`, { name: "乗っ取り", placeIds: [] }],
      ["DELETE", `/api/owner/lists/${list.id}`],
      ["PATCH", `/api/owner/friends/${friend.id}`, { action: "reissue" }],
      ["PATCH", `/api/owner/friends/${friend.id}`, { action: "revoke" }],
      ["PATCH", `/api/owner/questions/${question.id}`, { action: "close" }],
    ];
    for (const [method, path, body] of attempts) {
      const res = await send(other, method, path, body);
      expect(res.status, `${method} ${path}`).toBe(404);
      expect(await res.text()).not.toContain("ひみつ");
    }
    expect((await other("/api/owner/places/p/photos", jpegRequest(makeJpeg()))).status).toBe(404);
    expect(await snapshot()).toBe(before);
  });

  it("cannot be mixed into lists, in either direction", async () => {
    await insertPlace({ id: "mine" });
    await insertPlace({ id: "theirs", userId: "other" });
    const list = await jsonOf(await send(other, "POST", "/api/owner/lists", { name: "L", placeIds: ["mine", "theirs"] }));
    expect(list.placeIds).toEqual(["theirs"]);
    await send(call, "PUT", "/api/owner/places/mine/lists", { listIds: [list.id] });
    expect(await count("list_places")).toBe(1);
    await expect(env.DB.prepare("INSERT INTO list_places VALUES (?, 'mine', 9)").bind(list.id).run()).rejects.toThrow(/different users/);
  });

  it("answers go to the person who asked, and a friend link shows only its owner's places and photos", async () => {
    await insertPlace({ id: "mine" });
    await insertPlace({ id: "theirs", userId: "other" });
    await insertPhoto("ph-mine", "mine", 0);
    const q = await jsonOf(await send(other, "POST", "/api/owner/questions", { body: "どこ？" }));
    await send(anyone, "POST", `/api/q/${q.token}/answers`, { friendName: "B", comment: "", name: "回答の店", place: null });
    const names = async (c: typeof call) => (await jsonOf(await c("/api/owner/places"))).places.map((p: { name: string }) => p.name);
    expect(await names(call)).toEqual(["mine"]);
    expect((await names(other)).sort()).toEqual(["theirs", "回答の店"]);

    const { token } = await jsonOf(await send(other, "POST", "/api/owner/friends", { name: "B" }));
    // 見る人が別の帳面にログインしていても、リンクの持ち主の場所が出る
    expect((await jsonOf(await call(`/api/b/${token}/book`))).places.map((p: { id: string }) => p.id)).toEqual(["theirs"]);
    expect((await call(`/api/b/${token}/photos/ph-mine`)).status).toBe(404);
  });

  it("the tables refuse a row without an owner", async () => {
    for (const sql of [
      "INSERT INTO places (id, status, name) VALUES ('x', 'want', 'x')",
      "INSERT INTO lists (id, name, created_at) VALUES ('x', 'x', '')",
      `INSERT INTO friends (id, name, token, created_at) VALUES ('x', 'x', '${"t".repeat(32)}', '')`,
      `INSERT INTO questions (id, body, token, created_at, expires_at) VALUES ('x', 'x', '${"t".repeat(32)}', '', '')`,
    ]) {
      await expect(env.DB.prepare(sql).run(), sql).rejects.toThrow(/user_id is required/);
    }
  });
});

// ---- Google ----

const vars = { GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" };
const b64 = (v: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(v)))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

/** ログインの最初から最後まで。Google の返事は claims で変えられる */
async function login(sub: string, { origin = "http://localhost:5173", appEnv = "local", claims = {}, state, cookie, session: loggedIn }: { session?: string; origin?: string; appEnv?: string; claims?: object; state?: string; cookie?: string } = {}) {
  let nonce = "";
  const sent: URLSearchParams[] = [];
  const fetcher: Fetcher = async (input, init) => {
    expect(String(input)).toBe("https://oauth2.googleapis.com/token");
    sent.push(init!.body as URLSearchParams);
    const payload = { iss: "https://accounts.google.com", aud: "client", exp: Date.now() / 1000 + 60, sub, nonce, name: "山田 花子", email: `${sub}@example.com`, picture: "https://example.com/p.png", ...claims };
    return Response.json({ id_token: `h.${b64(payload)}.s` });
  };
  const c = makeCall(fetcher, null);
  const start = await c(`${origin}/api/auth/google`, {}, { appEnv, vars });
  const to = new URL(start.headers.get("Location")!);
  nonce = to.searchParams.get("nonce")!;
  const attempt = start.headers.get("Set-Cookie")!.split(";")[0]!;
  const back = await c(`${origin}/api/auth/google/callback?code=abc&state=${state ?? to.searchParams.get("state")}`, { headers: { Cookie: [cookie ?? attempt, loggedIn].filter(Boolean).join("; ") } }, { appEnv, vars });
  const session = back.headers.getSetCookie().find((v) => /^(osusume_session|__Host-osusume)=/.test(v));
  const me = session && (await jsonOf(await c(`${origin}/api/owner/me`, { headers: { Cookie: session.split(";")[0]! } }, { appEnv, vars })));
  return { to, sent, back, session, me };
}

describe("Google ログイン", () => {
  it("connects the first login on this Mac to the existing book, and gives others their own", async () => {
    const first = await login("g-1");
    expect(first.to.origin + first.to.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(first.to.searchParams)).toMatchObject({
      client_id: "client", redirect_uri: "http://localhost:5173/api/auth/google/callback", response_type: "code", scope: "openid email profile", code_challenge_method: "S256",
    });
    // 送った verifier が、最初に渡した challenge と合う
    const verifier = first.sent[0]!.get("code_verifier")!;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    expect(btoa(String.fromCharCode(...digest)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")).toBe(first.to.searchParams.get("code_challenge"));
    expect(first.back.headers.get("Location")).toBe("/");
    expect(first.me).toEqual({ id: "owner", name: "山田 花子", loginId: null, email: "g-1@example.com", picture: "https://example.com/p.png", linked: true });

    const second = await login("g-2");
    expect(second.me.id).not.toBe("owner");
    expect((await login("g-2")).me.id).toBe(second.me.id);
    expect((await login("g-1")).me.id).toBe("owner");
    expect(await count("users")).toBe(3); // owner, other, g-2
  });

  it("keeps a name already chosen", async () => {
    await send(call, "PATCH", "/api/owner/me", { name: "はな" });
    expect((await login("g-1")).me.name).toBe("はな");
  });

  it("once published, lets in only people it knows, and uses __Host- cookies", async () => {
    const published = { origin: "https://osusume.example", appEnv: "production" };
    const stranger = await login("g-1", published);
    expect(stranger.back.headers.get("Location")).toBe("/?login=closed");
    expect(stranger.session).toBeUndefined();
    expect(await count("users WHERE google_sub IS NOT NULL")).toBe(0);

    await login("g-1");
    const { me, session } = await login("g-1", published);
    expect(me.id).toBe("owner");
    expect(session).toMatch(/^__Host-osusume=/);
    for (const part of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"]) expect(session).toContain(part);
  });

  it.each([
    ["別の state", { state: "wrong" }],
    ["始めていないブラウザ", { cookie: "x=1" }],
    ["別の nonce", { claims: { nonce: "wrong" } }],
    ["別のアプリ宛て", { claims: { aud: "someone-else" } }],
    ["別の発行元", { claims: { iss: "https://evil.example" } }],
    ["期限切れ", { claims: { exp: 1 } }],
    ["番号なし", { claims: { sub: undefined } }],
  ])("refuses %s", async (_, options) => {
    const { back, session } = await login("g-1", options);
    expect(back.headers.get("Location")).toBe("/?login=failed");
    expect(session).toBeUndefined();
    expect(await count("users WHERE google_sub IS NOT NULL")).toBe(0);
  });

  it("offers Google only where it can come back, and only when it is set up", async () => {
    const options = async (url: string, v?: Partial<Cloudflare.Env>) => jsonOf(await anyone(url, {}, { vars: v }));
    expect(await options("http://localhost:5173/api/auth", vars)).toEqual({ google: true, signup: true, claims: true });
    expect(await options("http://192.168.1.2:5173/api/auth", vars)).toMatchObject({ google: false });
    expect(await options("http://localhost:5173/api/auth")).toMatchObject({ google: false });
    expect((await anyone("/api/auth/google")).headers.get("Location")).toBe("/?login=unavailable");
  });
});

describe("ログアウト・設定", () => {
  it("logs out only this device", async () => {
    await env.DB.prepare("INSERT INTO sessions SELECT 'another-device', user_id, expires_at FROM sessions WHERE user_id = 'owner'").run();
    await send(call, "POST", "/api/auth/logout");
    expect((await call("/api/owner/me")).status).toBe(401);
    expect(await count("sessions WHERE token_hash = 'another-device'")).toBe(1);
  });

  it("is closed to other sites, and MCP stays on this Mac", async () => {
    const evil = { Origin: "https://evil.example" };
    expect((await send(anyone, "POST", "/api/auth/password/login", { id: "hana", password: "password1" }, evil)).status).toBe(403);
    expect((await send(call, "DELETE", "/api/owner/me", undefined, evil)).status).toBe(403);
    expect((await call("/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }, { appEnv: "production" })).status).toBe(403);
  });

  it("shows the chosen name to friends", async () => {
    const { token } = await jsonOf(await send(call, "POST", "/api/owner/friends", { name: "A" }));
    expect(await jsonOf(await send(call, "PATCH", "/api/owner/me", { name: " は‮な " }))).toMatchObject({ name: "はな" });
    expect((await jsonOf(await anyone(`/api/b/${token}/book`))).ownerName).toBe("はな");
    expect((await send(call, "PATCH", "/api/owner/me", { name: "あ".repeat(21) })).status).toBe(400);
    expect((await send(call, "PATCH", "/api/owner/me", { email: "x@example.com" })).status).toBe(400);
  });

  it("deletes everything of that person, and nothing of others", async () => {
    await insertPlace({ id: "mine" });
    await insertPlace({ id: "theirs", userId: "other" });
    await insertPhoto("ph-mine", "mine", 0);
    await insertPhoto("ph-theirs", "theirs", 0);
    await send(call, "POST", "/api/owner/lists", { name: "L", placeIds: ["mine"] });
    await send(call, "POST", "/api/owner/friends", { name: "A" });
    const q = await jsonOf(await send(call, "POST", "/api/owner/questions", { body: "どこ？" }));
    await send(anyone, "POST", `/api/q/${q.token}/answers`, { friendName: "B", comment: "", name: "回答の店", place: null });

    expect((await send(call, "DELETE", "/api/owner/me")).status).toBe(200);

    for (const table of ["lists", "list_places", "friends", "questions"]) expect(await count(table), table).toBe(0);
    expect(await count("places")).toBe(1);
    expect(await count("sessions")).toBe(1);
    expect((await env.PHOTOS.list()).objects.map((o) => o.key)).toEqual(["test/ph-theirs"]);
    expect((await call("/api/owner/me", { headers: { Cookie: cookieOf("owner") } })).status).toBe(401);
    expect((await other("/api/owner/photos/ph-theirs")).status).toBe(200);
  });
});

describe("ID とパスワード", () => {
  const P = "/api/auth/password";
  const signup = (id: unknown, password: unknown) => send(anyone, "POST", `${P}/signup`, { id, password });
  const tryLogin = (id: string, password: string) => send(anyone, "POST", `${P}/login`, { id, password });
  const meOf = async (res: Response) => {
    const cookie = res.headers.get("Set-Cookie")?.split(";")[0];
    return cookie ? jsonOf(await anyone("/api/owner/me", { headers: { Cookie: cookie } })) : null;
  };

  it("gives the existing book to the first person who signs up, and new books to others", async () => {
    await insertPlace({ id: "old" });
    expect((await jsonOf(await anyone("/api/auth"))).claims).toBe(true);
    expect(await meOf(await signup(" Hana ", "password1"))).toMatchObject({ id: "owner", loginId: "hana", linked: false });
    expect((await jsonOf(await anyone("/api/auth"))).claims).toBe(false);
    const second = await meOf(await signup("taro", "password2"));
    expect(second.id).not.toBe("owner");

    expect((await meOf(await tryLogin("HANA", "password1"))).id).toBe("owner");
    expect((await meOf(await tryLogin("taro", "password2"))).id).toBe(second.id);
    // 生のパスワードは残さない
    const { results } = await env.DB.prepare("SELECT hash FROM passwords").all<{ hash: string }>();
    for (const { hash } of results) expect(hash).toMatch(/^pbkdf2-sha256\$100000\$[^$]{24}\$[^$]{44}$/);
  });

  it("says the same for a wrong password and an unknown ID", async () => {
    await signup("hana", "password1");
    const bodies = await Promise.all([tryLogin("hana", "password2"), tryLogin("nobody", "password1")].map(async (r) => [(await r).status, await (await r).text()]));
    expect(bodies[0]).toEqual([400, '{"error":"IDかパスワードが違います"}']);
    expect(bodies[1]).toEqual(bodies[0]);
  });

  it("stops guessing after 10 tries, even at once, and forgives after a while", async () => {
    await signup("hana", "password1");
    const statuses = (await Promise.all(Array.from({ length: 14 }, () => tryLogin("hana", "wrong-one")))).map((r) => r.status);
    expect(statuses.filter((s) => s === 400)).toHaveLength(10);
    expect((await tryLogin("hana", "password1")).status).toBe(429);
    await env.DB.prepare("UPDATE login_attempts SET since = '2020-01-01T00:00:00.000Z'").run();
    expect((await tryLogin("hana", "password1")).status).toBe(200);
    expect(await count("login_attempts")).toBe(0);
  });

  it("rejects bad or taken IDs, and short passwords", async () => {
    for (const [id, pw] of [["ab", "password1"], ["はな", "password1"], ["a b c", "password1"], ["hana", "short"], ["hana", undefined], [undefined, "password1"], [1, 2]]) {
      expect((await signup(id, pw)).status, JSON.stringify([id, pw])).toBe(400);
    }
    expect((await signup("hana", "password1")).status).toBe(201);
    const users = await count("users");
    expect((await signup("Hana", "password2")).status).toBe(409);
    expect(await count("users")).toBe(users);
  });

  it("changes the password only with the current one, and logs out other devices", async () => {
    const cookie = (await signup("hana", "password1")).headers.get("Set-Cookie")!.split(";")[0]!;
    const elsewhere = (await tryLogin("hana", "password1")).headers.get("Set-Cookie")!.split(";")[0]!;
    const change = (body: object) => send(anyone, "PUT", P, body, { Cookie: cookie });
    expect((await change({ current: "wrong-one", password: "password9" })).status).toBe(400);
    expect((await change({ password: "password9" })).status).toBe(400);
    expect((await change({ id: "other-id", current: "password1", password: "password9" })).status).toBe(400);
    expect((await change({ current: "password1", password: "password9" })).status).toBe(200);
    expect((await anyone("/api/owner/me", { headers: { Cookie: cookie } })).status).toBe(200);
    expect((await anyone("/api/owner/me", { headers: { Cookie: elsewhere } })).status).toBe(401);
    expect((await tryLogin("hana", "password1")).status).toBe(400);
    expect((await tryLogin("hana", "password9")).status).toBe(200);
    expect((await send(anyone, "PUT", P, { password: "password9" })).status).toBe(401);
  });

  it("survives a double tap on sign-up", async () => {
    const statuses = (await Promise.all([signup("hana", "password1"), signup("hana2", "password1")])).map((r) => r.status).sort();
    expect([[201, 201], [201, 409]]).toContainEqual(statuses);
    expect(await count("passwords WHERE user_id = 'owner'")).toBe(1);
  });

  it("lets someone already logged in choose an ID", async () => {
    expect((await send(call, "PUT", P, { id: "hana", password: "password1" })).status).toBe(200);
    expect(await jsonOf(await call("/api/owner/me"))).toMatchObject({ loginId: "hana" });
    expect((await send(other, "PUT", P, { id: "hana", password: "password1" })).status).toBe(409);
  });

  it("is not open for new people once published, but existing people can log in", async () => {
    await signup("hana", "password1");
    const post = (path: string, body: object) => anyone(`https://osusume.example${P}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, { appEnv: "production" });
    expect((await post("/signup", { id: "taro", password: "password1" })).status).toBe(403);
    const res = await post("/login", { id: "hana", password: "password1" });
    expect(res.headers.get("Set-Cookie")).toMatch(/^__Host-osusume=.*Secure/);
  });

  it("can move the same book to Google later", async () => {
    const taro = (await signup("hana", "password1")) && (await signup("taro", "password2"));
    const cookie = taro.headers.get("Set-Cookie")!.split(";")[0]!;
    const { id } = await jsonOf(await anyone("/api/owner/me", { headers: { Cookie: cookie } }));
    expect((await login("g-9", { appEnv: "production", session: cookie })).me).toMatchObject({ id, loginId: "taro", linked: true });
    expect((await login("g-9")).me.id).toBe(id);
  });
});
