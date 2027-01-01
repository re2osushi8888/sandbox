import { describe, expect, it } from "vitest";
import { insertPlace, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

resetStorage();
const call = makeCall();

async function newFriendLink(name = "友達") {
  return jsonOf<{ id: string; token: string }>(await send(call, "POST", "/api/owner/friends", { name }));
}

describe("リンクの発行・停止・再発行", () => {
  it("issues tokens of at least 128 bits in base64url, one per friend", async () => {
    const a = await newFriendLink("A");
    const b = await newFriendLink("B");
    for (const { token } of [a, b]) {
      expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(token.length * 6).toBeGreaterThanOrEqual(128);
    }
    expect(a.token).not.toBe(b.token);
  });

  it("returns the link in the shape the UI expects", async () => {
    const res = await send(call, "POST", "/api/owner/friends", { name: "サキ" });
    expect(res.status).toBe(201);
    const link = await jsonOf(res);
    expect(Object.keys(link).sort()).toEqual(["createdAt", "id", "name", "revokedAt", "token"]);
    expect(link).toMatchObject({ name: "サキ", revokedAt: null });
    expect((await jsonOf(await call("/api/owner/friends"))).friends).toEqual([link]);
  });

  it("kills the old token at once on reissue and serves the new one", async () => {
    await insertPlace({ id: "open", name: "公開" });
    const link = await newFriendLink();
    expect((await call(`/api/b/${link.token}/book`)).status).toBe(200);

    const res = await send(call, "PATCH", `/api/owner/friends/${link.id}`, { action: "reissue" });
    const fresh = await jsonOf<{ token: string }>(res);

    expect(fresh.token).not.toBe(link.token);
    expect((await call(`/api/b/${link.token}/book`)).status).toBe(404);
    expect((await call(`/api/b/${fresh.token}/book`)).status).toBe(200);
  });

  it("revokes a link and keeps the first revoke time when asked twice", async () => {
    const link = await newFriendLink();
    const first = await jsonOf(await send(call, "PATCH", `/api/owner/friends/${link.id}`, { action: "revoke" }));
    const second = await jsonOf(await send(call, "PATCH", `/api/owner/friends/${link.id}`, { action: "revoke" }));
    expect(first.revokedAt).toEqual(expect.any(String));
    expect(second.revokedAt).toBe(first.revokedAt);
  });

  it("rejects unknown actions, unknown fields, overlong names and missing friends", async () => {
    const link = await newFriendLink();
    const path = `/api/owner/friends/${link.id}`;
    for (const [method, url, body] of [
      ["PATCH", path, { action: "delete" }],
      ["PATCH", path, { action: "revoke", name: "x" }],
      ["POST", "/api/owner/friends", { name: "あ".repeat(41) }],
      ["POST", "/api/owner/friends", { name: "" }],
      ["POST", "/api/owner/friends", { name: "A", token: "mine" }],
    ] as const) {
      const res = await send(call, method, url, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect((await jsonOf(res)).error).toEqual(expect.any(String));
    }
    expect((await send(call, "PATCH", "/api/owner/friends/nope", { action: "revoke" })).status).toBe(404);
    expect((await send(call, "POST", "/api/owner/friends", { name: "あ".repeat(40) })).status).toBe(201);
  });
});
