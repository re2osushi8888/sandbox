import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { insertKey, insertPhoto, insertPlace, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

resetStorage();

const call = makeCall();
const otherUser = makeCall(undefined, "other");
const anonymous = makeCall(undefined, null);

const mcp = (token: string, method: string, params?: unknown) => send(anonymous, "POST", "/mcp", { jsonrpc: "2.0", id: 1, method, params }, { Authorization: `Bearer ${token}` });
const toolText = async (token: string, name: string, args: unknown = {}) => {
  const { result, error } = await jsonOf(await mcp(token, "tools/call", { name, arguments: args }));
  return { text: (result?.content[0].text ?? error.message) as string, isError: Boolean(result?.isError ?? error) };
};
const issue = async (name = "Claude", by = call) => jsonOf<{ id: string; token: string }>(await send(by, "POST", "/api/owner/keys", { name }));

describe("キーを作る・止める", () => {
  it("shows the key only once, keeps only a hash, and lists the last use", async () => {
    const res = await send(call, "POST", "/api/owner/keys", { name: " Claude " });
    expect(res.status).toBe(201);
    const made = await jsonOf(res);
    expect(made.token).toMatch(/^osu_[A-Za-z0-9_-]{32}$/);
    expect(made).toMatchObject({ name: "Claude", canEdit: false, lastUsedAt: null });

    const stored = (await env.DB.prepare("SELECT * FROM api_keys").all()).results[0]!;
    expect(JSON.stringify(stored)).not.toContain(made.token);

    expect((await mcp(made.token, "ping")).status).toBe(200);
    const { keys } = await jsonOf(await call("/api/owner/keys"));
    expect(keys).toHaveLength(1);
    expect(keys[0].lastUsedAt).not.toBeNull();
    expect(JSON.stringify(keys)).not.toContain(made.token);
    expect(keys[0]).not.toHaveProperty("token");
  });

  it("stops working as soon as it is stopped, and only for its owner", async () => {
    const { id, token } = await issue();
    expect((await send(otherUser, "DELETE", `/api/owner/keys/${id}`)).status).toBe(404);
    expect((await send(otherUser, "PATCH", `/api/owner/keys/${id}`, { canEdit: true })).status).toBe(404);
    expect((await mcp(token, "ping")).status).toBe(200);
    expect((await send(call, "DELETE", `/api/owner/keys/${id}`)).status).toBe(200);
    expect((await mcp(token, "ping")).status).toBe(401);
  });

  it("stops at ten keys per person", async () => {
    for (let i = 0; i < 10; i++) expect((await send(call, "POST", "/api/owner/keys", { name: `k${i}` })).status).toBe(201);
    expect((await send(call, "POST", "/api/owner/keys", { name: "k10" })).status).toBe(409);
    expect((await send(otherUser, "POST", "/api/owner/keys", { name: "k" })).status).toBe(201);
  });

  it("disappears with the account", async () => {
    const { token } = await issue("Claude", otherUser);
    expect((await send(otherUser, "DELETE", "/api/owner/me")).status).toBe(200);
    expect((await mcp(token, "ping")).status).toBe(401);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM api_keys").first())!.n).toBe(0);
  });

  it("limits each key to sixty requests a minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const token = await insertKey();
      const other = await insertKey("other");
      for (let i = 0; i < 60; i++) expect((await mcp(token, "ping")).status).toBe(200);
      expect((await mcp(token, "ping")).status).toBe(429);
      expect((await mcp(other, "ping")).status).toBe(200);
      vi.setSystemTime(Date.now() + 61_000);
      expect((await mcp(token, "ping")).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses more than ten messages in one request", async () => {
    const token = await insertKey();
    const res = await send(anonymous, "POST", "/mcp", Array.from({ length: 11 }, (_, id) => ({ jsonrpc: "2.0", id, method: "ping" })), { Authorization: `Bearer ${token}` });
    expect(res.status).toBe(400);
  });
});

describe("キーでできること", () => {
  it("reads only the key owner's places", async () => {
    await insertPlace({ id: "mine", name: "わたしの店" });
    await insertPlace({ id: "theirs", name: "ほかの人の店", userId: "other" });
    const token = await insertKey("other", { canEdit: true });
    const listed = await toolText(token, "list_places");
    expect(listed.text).toContain("ほかの人の店");
    expect(listed.text).not.toContain("わたしの店");
    expect((await toolText(token, "update_place", { id: "mine", name: "乗っ取り" })).isError).toBe(true);
    expect((await env.DB.prepare("SELECT name FROM places WHERE id = 'mine'").first())!.name).toBe("わたしの店");
  });

  it("hides and refuses update_place without the permission", async () => {
    await insertPlace({ id: "p", name: "元" });
    const { id, token } = await issue();
    const names = async () => (await jsonOf(await mcp(token, "tools/list"))).result.tools.map((t: { name: string }) => t.name);
    expect(await names()).not.toContain("update_place");
    const refused = await toolText(token, "update_place", { id: "p", name: "変えた" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("許可がありません");
    expect((await env.DB.prepare("SELECT name FROM places WHERE id = 'p'").first())!.name).toBe("元");

    await send(call, "PATCH", `/api/owner/keys/${id}`, { canEdit: true });
    expect(await names()).toContain("update_place");
    expect((await toolText(token, "update_place", { id: "p", name: "変えた" })).isError).toBe(false);
  });

  it("is not a login: every owner API, and every forbidden action, stays closed to it", async () => {
    await insertPlace({ id: "p", visibility: "private", note: "一言" });
    await insertPhoto("ph", "p", 0);
    const token = await insertKey("owner", { canEdit: true });
    const headers = { Authorization: `Bearer ${token}` };
    for (const [method, path, body] of [
      ["GET", "/api/owner/places"],
      ["DELETE", "/api/owner/places/p"],
      ["PATCH", "/api/owner/places/p", { visibility: "friends" }],
      ["POST", "/api/owner/friends", { name: "x" }],
      ["GET", "/api/owner/friends"],
      ["PUT", "/api/owner/lists/x/link"],
      ["POST", "/api/owner/invitations", { name: "x" }],
      ["POST", "/api/owner/questions", { body: "x" }],
      ["GET", "/api/owner/received"],
      ["GET", "/api/owner/saved"],
      ["GET", "/api/owner/photos/ph"],
      ["DELETE", "/api/owner/photos/ph"],
      ["GET", "/api/owner/keys"],
      ["POST", "/api/owner/keys", { name: "x" }],
      ["DELETE", "/api/owner/me"],
    ] as const) {
      expect((await send(anonymous, method, path, body, headers)).status, `${method} ${path}`).toBe(401);
    }
    for (const change of [{ visibility: "friends" }, { status: "went" }, { note: "x" }, { photoIds: [] }, { delete: true }]) {
      expect((await toolText(token, "update_place", { id: "p", ...change })).isError, JSON.stringify(change)).toBe(true);
    }
    const row = await env.DB.prepare("SELECT visibility, status, note FROM places WHERE id = 'p'").first();
    expect(row).toEqual({ visibility: "private", status: "went", note: "一言" });
  });
});
