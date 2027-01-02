import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { insertPlace, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

// 招待を付けて送ったリストのリンク。招待は URL に入れず、X-Invitation で受け取る

resetStorage();
const owner = makeCall();
const other = makeCall(undefined, "other");
const anyone = makeCall(undefined, null);
const SITE = "https://osusume.example";
const published = { appEnv: "production" };
const I = "/api/owner/invitations";

const invite = async () => jsonOf<{ id: string; token: string }>(await send(owner, "POST", I, { name: "鎌倉さんぽ" }));
const check = async (token: string) => (await anyone(`${SITE}/api/join`, { headers: { "X-Invitation": token } }, published)).status;
const signup = (id: string, token: string) =>
  anyone(`${SITE}/api/auth/password/signup`, { method: "POST", headers: { "Content-Type": "application/json", "X-Invitation": token }, body: JSON.stringify({ id, password: "password1" }) }, published);
const used = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM invitation_uses").first<{ n: number }>())!.n;

const sharedList = async () => {
  await insertPlace({ id: "cafe", name: "喫茶", status: "want" });
  const { id } = await jsonOf<{ id: string }>(await send(owner, "POST", "/api/owner/lists", { name: "鎌倉さんぽ", placeIds: ["cafe"] }));
  const { token } = await jsonOf<{ token: string }>(await send(owner, "PUT", `/api/owner/lists/${id}/link`));
  return { id, token };
};

describe("リストに招待を付けて送る", () => {
  it("lets one brand-new person register and save the list, and not the next one it was forwarded to", async () => {
    const list = await sharedList();
    const { token } = await invite();
    expect(await check(token)).toBe(200);

    const res = await signup("friend", token);
    expect(res.status).toBe(201);
    const cookie = res.headers.get("Set-Cookie")!.split(";")[0]!;
    const saved = await anyone(`${SITE}/api/owner/saved`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify({ token: list.token }) }, published);
    expect(saved.status).toBeLessThan(300);

    expect(await check(token)).toBe(404);
    expect((await signup("second", token)).status).toBe(404);
    // リストは、招待が使われたあとも開ける
    expect((await anyone(`${SITE}/api/l/${list.token}/book`, {}, published)).status).toBe(200);
  });

  it("refuses an expired or cancelled invitation while the list still opens", async () => {
    const list = await sharedList();
    const cancelled = await invite();
    await send(owner, "DELETE", `${I}/${cancelled.id}`);
    const expired = await invite();
    await env.DB.prepare("UPDATE invitations SET expires_at = '2020-01-01T00:00:00.000Z'").run();
    for (const { token } of [cancelled, expired]) {
      expect(await check(token)).toBe(404);
      expect((await signup("friend", token)).status).toBe(404);
    }
    expect((await anyone(`${SITE}/api/l/${list.token}/book`, {}, published)).status).toBe(200);
  });

  it("does not spend the invitation when someone with an account logs in", async () => {
    await signup("already", (await invite()).token);
    const { token } = await invite();
    const login = await anyone(`${SITE}/api/auth/password/login`, { method: "POST", headers: { "Content-Type": "application/json", "X-Invitation": token }, body: JSON.stringify({ id: "already", password: "password1" }) }, published);
    expect(login.status).toBe(200);
    expect(await used()).toBe(1);
    expect(await check(token)).toBe(200);
  });

  it("keeps the invitation and the list link independent", async () => {
    const list = await sharedList();
    const first = await invite();
    await send(owner, "DELETE", `/api/owner/lists/${list.id}/link`);
    expect(await check(first.token)).toBe(200);
    const again = await jsonOf<{ token: string }>(await send(owner, "PUT", `/api/owner/lists/${list.id}/link`));
    await send(owner, "DELETE", `${I}/${first.id}`);
    expect((await anyone(`${SITE}/api/l/${again.token}/book`, {}, published)).status).toBe(200);
  });

  it("cannot be made by anyone but the owner", async () => {
    expect((await send(other, "POST", I, { name: "鎌倉さんぽ" })).status).toBe(403);
  });
});
