import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { ownerInviteSql, sha256 } from "../../../scripts/owner-invite-sql";
import { jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

resetStorage();
const call = makeCall();
const other = makeCall(undefined, "other");
const anyone = makeCall(undefined, null);
const count = async (sql: string) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).first<{ n: number }>())!.n;

const SITE = "https://osusume.example";
const published = { appEnv: "production" };
const I = "/api/owner/invitations";

const invite = async (name = "") => jsonOf<{ id: string; token: string }>(await send(call, "POST", I, { name }));
const list = async () => (await jsonOf<{ invitations: { id: string; usedAt: string | null }[] }>(await call(I))).invitations;
const open = async (token: string, headers = {}) => {
  const res = await anyone(`${SITE}/api/join/${token}`, { headers }, published);
  return [res.status, await res.text()];
};
/** 公開したあとの登録 */
const signup = (id: string, token?: string) =>
  anyone(
    `${SITE}/api/auth/password/signup${token === undefined ? "" : `?invite=${token}`}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, password: "password1" }) },
    published,
  );
const cookieFrom = (res: Response) => res.headers.get("Set-Cookie")!.split(";")[0]!;
const meOf = async (res: Response) => jsonOf(await anyone(`${SITE}/api/owner/me`, { headers: { Cookie: cookieFrom(res) } }, published));
const expire = () => env.DB.prepare("UPDATE invitations SET expires_at = '2020-01-01T00:00:00.000Z'").run();
const DEAD = [404, '{"error":"not_found"}'];

describe("招待を作る", () => {
  it("shows the link once, and keeps only its hash", async () => {
    const { token, ...made } = await invite("サキ");
    expect(token).toMatch(/^[\w-]{32}$/);
    expect(made).toMatchObject({ name: "サキ", usedAt: null });
    expect(await jsonOf(await call(I))).toEqual({ invitations: [made] });
    const { results } = await env.DB.prepare("SELECT * FROM invitations").all();
    expect(JSON.stringify(results)).not.toContain(token);
  });

  it("is only for the owner of this book, not for everyone who registered", async () => {
    const { id } = await invite();
    for (const res of [await send(other, "POST", I, { name: "" }), await other(I), await send(other, "DELETE", `${I}/${id}`)]) expect(res.status).toBe(403);
    // 招待で登録した人も、公開したあとも、同じ
    const invited = cookieFrom(await signup("saki", (await invite()).token));
    expect((await anyone(`${SITE}${I}`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: invited }, body: '{"name":""}' }, published)).status).toBe(403);
    expect((await send(anyone, "POST", I, { name: "" })).status).toBe(401);
    expect(await count("invitations")).toBe(2);
  });

  it("refuses an overlong memo, a missing one and unknown fields", async () => {
    for (const body of [{ name: "あ".repeat(41) }, {}, { name: "", expiresAt: "2099-01-01" }, { name: "", user_id: null }]) expect((await send(call, "POST", I, body)).status).toBe(400);
  });
});

describe("招待で登録する", () => {
  it("once published, opens sign-up to one person per link", async () => {
    await call("/api/owner/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: '{"name":"はな"}' });
    const { token } = await invite("サキ");
    expect(await open(token)).toEqual([200, '{"loggedIn":false,"from":"はな"}']);
    const res = await signup("saki", token);
    expect(res.status).toBe(201);
    expect(["owner", "other"]).not.toContain((await meOf(res)).id);
    expect((await list())[0]!.usedAt).toEqual(expect.any(String));
    expect((await signup("taro", token)).status).toBe(404);
    expect(await count("passwords")).toBe(1);
  });

  it("refuses everyone without one", async () => {
    expect((await signup("taro")).status).toBe(403);
    expect((await signup("taro", "")).status).toBe(404);
    expect((await signup("taro", "x".repeat(32))).status).toBe(404);
    expect(await count("users")).toBe(2);
  });

  it("lets in only one of many people who use it at the same time", async () => {
    const { token } = await invite();
    const statuses = (await Promise.all(["p-1", "p-2", "p-3", "p-4", "p-5"].map((id) => signup(id, token)))).map((res) => res.status);
    expect(statuses.sort()).toEqual([201, 404, 404, 404, 404]);
    expect(await count("users")).toBe(3);
  });

  it("keeps the link when registration fails", async () => {
    await signup("taken", (await invite()).token);
    const { token } = await invite();
    expect((await signup("taken", token)).status).toBe(409);
    expect((await signup("x", token)).status).toBe(400);
    expect(await count("users")).toBe(3);
    expect((await signup("free", token)).status).toBe(201);
  });

  it("ends after 7 days", async () => {
    const { token } = await invite();
    const [row] = await list();
    expect(Date.parse((row as unknown as { expiresAt: string }).expiresAt) - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
    await expire();
    expect((await signup("saki", token)).status).toBe(404);
    expect(await count("users")).toBe(2);
  });

  it("gives one answer for used, expired, cancelled and unknown links", async () => {
    const used = await invite();
    await signup("saki", used.token);
    const cancelled = await invite();
    expect((await send(call, "DELETE", `${I}/${cancelled.id}`)).status).toBe(200);
    for (const token of [used.token, cancelled.token, "nope"]) expect(await open(token)).toEqual(DEAD);
    const expired = await invite();
    await expire();
    expect(await open(expired.token)).toEqual(DEAD);
    for (const token of [used.token, cancelled.token, expired.token, "nope"]) {
      const res = await signup("taro", token);
      expect([res.status, await res.text()]).toEqual(DEAD);
    }
  });

  it("stays used after the person leaves, and cannot be cancelled", async () => {
    const { id, token } = await invite();
    const cookie = cookieFrom(await signup("saki", token));
    expect((await send(call, "DELETE", `${I}/${id}`)).status).toBe(404);
    expect((await anyone(`${SITE}/api/owner/me`, { method: "DELETE", headers: { Cookie: cookie } }, published)).status).toBe(200);
    expect(await open(token)).toEqual(DEAD);
    expect((await signup("taro", token)).status).toBe(404);
  });

  it("tells someone already logged in, whatever the link", async () => {
    const { token } = await invite();
    const cookie = cookieFrom(await signup("saki", token));
    for (const link of [token, "nope"]) expect(await open(link, { Cookie: cookie })).toEqual([200, '{"loggedIn":true}']);
  });

  it("does not give the unclaimed local book to an invited person", async () => {
    const { token } = await invite();
    const invited = await send(anyone, "POST", `/api/auth/password/signup?invite=${token}`, { id: "saki", password: "password1" });
    expect(invited.status).toBe(201);
    expect(await count("passwords WHERE user_id = 'owner'")).toBe(0);
  });
});

describe("持ち主の最初の1本（mise run owner-invite）", () => {
  const TOKEN = "first-token-for-the-owner-000000";
  const make = async (token = TOKEN) => {
    const results = await env.DB.batch(ownerInviteSql({ id: crypto.randomUUID(), hash: await sha256(token), now: new Date() }).map((sql) => env.DB.prepare(sql)));
    return results.at(-1)!.results.length;
  };

  it("opens the owner's book on an empty published site, only once", async () => {
    await env.DB.prepare("DELETE FROM users").run();
    expect(await make()).toBe(1);
    expect(await open(TOKEN)).toEqual([200, '{"loggedIn":false,"from":""}']);
    const statuses = await Promise.all([signup("hana", TOKEN), signup("taro", TOKEN)]);
    expect(statuses.map((res) => res.status).sort()).toEqual([201, 404]);
    expect((await meOf(statuses.find((res) => res.status === 201)!)).id).toBe("owner");
    expect(await make()).toBe(0);
  });

  it("is dead once the owner has any way to log in", async () => {
    await make();
    await env.DB.prepare("UPDATE users SET google_sub = 'g-owner' WHERE id = 'owner'").run();
    expect(await open(TOKEN)).toEqual(DEAD);
    expect((await signup("taro", TOKEN)).status).toBe(404);
    expect(await count("passwords")).toBe(0);
  });

  it("replaces the one made before, and does not show in the owner's list", async () => {
    await make();
    await make("second-token-for-the-owner-00000");
    expect(await open(TOKEN)).toEqual(DEAD);
    expect(await list()).toEqual([]);
  });
});
