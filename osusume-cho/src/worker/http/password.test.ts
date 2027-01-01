import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { insertPlace, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

resetStorage();
const call = makeCall();
const other = makeCall(undefined, "other");
const anyone = makeCall(undefined, null);
const count = async (sql: string) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).first<{ n: number }>())!.n;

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

  it("ends the session this browser had when it logs in again", async () => {
    const cookieFrom = (res: Response) => res.headers.get("Set-Cookie")!.split(";")[0]!;
    const before = cookieFrom(await signup("hana", "password1"));
    const after = cookieFrom(await send(anyone, "POST", `${P}/login`, { id: "hana", password: "password1" }, { Cookie: before }));
    expect((await anyone("/api/owner/me", { headers: { Cookie: after } })).status).toBe(200);
    expect((await anyone("/api/owner/me", { headers: { Cookie: before } })).status).toBe(401);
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
});
