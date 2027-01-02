import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { ownerInviteSql, sha256 } from "../../../scripts/owner-invite-sql";
import type { Fetcher } from "../ports/system";
import { jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

resetStorage();
const call = makeCall();
const anyone = makeCall(undefined, null);
const count = async (sql: string) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).first<{ n: number }>())!.n;

const vars = { GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" };
const b64 = (v: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(v)))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

/** ログインの最初から最後まで。Google の返事は claims で変えられる */
async function login(sub: string, { origin = "http://localhost:5173", appEnv = "local", claims = {}, state, cookie, invite, session: loggedIn }: { invite?: string; session?: string; origin?: string; appEnv?: string; claims?: object; state?: string; cookie?: string } = {}) {
  let nonce = "";
  const sent: URLSearchParams[] = [];
  const fetcher: Fetcher = async (input, init) => {
    expect(String(input)).toBe("https://oauth2.googleapis.com/token");
    sent.push(init!.body as URLSearchParams);
    const payload = { iss: "https://accounts.google.com", aud: "client", exp: Date.now() / 1000 + 60, sub, nonce, name: "山田 花子", email: `${sub}@example.com`, picture: "https://example.com/p.png", ...claims };
    return Response.json({ id_token: `h.${b64(payload)}.s` });
  };
  const c = makeCall(fetcher, null);
  const start = await c(`${origin}/api/auth/google${invite === undefined ? "" : `?invite=${invite}`}`, {}, { appEnv, vars });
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

  describe("公開したあとの招待", () => {
    const published = { origin: "https://osusume.example", appEnv: "production" };
    const invite = async () => (await jsonOf<{ token: string }>(await send(call, "POST", "/api/owner/invitations", { name: "" }))).token;

    it("lets in one new person per invitation, and never into the owner's book", async () => {
      const token = await invite();
      const first = await login("g-1", { ...published, invite: token });
      expect(first.to.href).not.toContain(token);
      expect(first.me).toMatchObject({ name: "山田 花子", linked: true });
      expect(["owner", "other"]).not.toContain(first.me.id);

      const second = await login("g-2", { ...published, invite: token });
      expect([second.back.headers.get("Location"), second.session]).toEqual(["/?login=uninvited", undefined]);
      expect(await count("users")).toBe(3);
      // 登録した人は、使い終わった招待を付けて来ても、そのまま入れる
      expect((await login("g-1", { ...published, invite: token })).me.id).toBe(first.me.id);
    });

    it("lets in only one of two people who use it at the same time", async () => {
      const token = await invite();
      const both = await Promise.all([login("g-1", { ...published, invite: token }), login("g-2", { ...published, invite: token })]);
      expect(both.map(({ back }) => back.headers.get("Location")).sort()).toEqual(["/", "/?login=uninvited"]);
      expect(await count("users")).toBe(3);
    });

    it("does not spend the invitation of someone it already knows", async () => {
      await login("g-1");
      const token = await invite();
      expect((await login("g-1", { ...published, invite: token })).me.id).toBe("owner");
      expect(await count("invitation_uses")).toBe(0);
    });

    it("refuses an expired invitation", async () => {
      const token = await invite();
      await env.DB.prepare("UPDATE invitations SET expires_at = '2020-01-01T00:00:00.000Z'").run();
      expect((await login("g-1", { ...published, invite: token })).back.headers.get("Location")).toBe("/?login=uninvited");
      expect(await count("users")).toBe(2);
    });

    it("opens the owner's book with the first invitation, even when its data was moved there before", async () => {
      await env.DB.batch(ownerInviteSql({ id: crypto.randomUUID(), hash: await sha256("first"), now: new Date() }).map((sql) => env.DB.prepare(sql)));
      expect((await login("g-1", { ...published, invite: "first" })).me).toMatchObject({ id: "owner", linked: true });
      expect((await login("g-2", { ...published, invite: "first" })).back.headers.get("Location")).toBe("/?login=uninvited");
    });

    it("refuses an empty or overlong invitation", async () => {
      for (const bad of ["", "x".repeat(6000)]) expect((await login("g-1", { ...published, invite: bad })).back.headers.get("Location")).toBe("/?login=uninvited");
    });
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

  it("can move the same book to Google later", async () => {
    const signup = (id: string, password: string) => send(anyone, "POST", "/api/auth/password/signup", { id, password });
    const taro = (await signup("hana", "password1")) && (await signup("taro", "password2"));
    const cookie = taro.headers.get("Set-Cookie")!.split(";")[0]!;
    const { id } = await jsonOf(await anyone("/api/owner/me", { headers: { Cookie: cookie } }));
    expect((await login("g-9", { appEnv: "production", session: cookie })).me).toMatchObject({ id, loginId: "taro", linked: true });
    expect((await login("g-9")).me.id).toBe(id);
  });
});

describe("預けた招待で Google から登録する", () => {
  it("takes the invitation from the cookie set before leaving, so it is in no URL", async () => {
    const { token } = await jsonOf<{ token: string }>(await send(call, "POST", "/api/owner/invitations", { name: "" }));
    const origin = "https://osusume.example";
    const held = await anyone(`${origin}/api/auth/google/invitation`, { method: "POST", headers: { "X-Invitation": token } }, { appEnv: "production", vars });
    const cookie = held.headers.get("Set-Cookie")!;
    expect(cookie).toContain("HttpOnly");
    const start = await anyone(`${origin}/api/auth/google`, { headers: { Cookie: cookie.split(";")[0]! } }, { appEnv: "production", vars });
    expect(start.headers.get("Location")).not.toContain(token);
    // 招待は、行き来する間の Cookie に移り、預かった Cookie は消える
    const cookies = start.headers.getSetCookie();
    expect(cookies.find((c) => c.startsWith("__Host-osusume_oauth="))).toContain(token);
    expect(cookies.find((c) => c.startsWith("__Host-osusume_invitation="))).toContain("Max-Age=0");
  });
});
