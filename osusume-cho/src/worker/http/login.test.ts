import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { cookieOf, insertPhoto, insertPlace, jpegRequest, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";
import { makeJpeg } from "../testing/jpeg";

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
    await expect(env.DB.prepare("INSERT INTO list_places (list_id, place_id, position) VALUES (?, 'mine', 9)").bind(list.id).run()).rejects.toThrow(/different users/);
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

describe("ログアウト・設定", () => {
  it("logs out only this device", async () => {
    await env.DB.prepare("INSERT INTO sessions SELECT 'another-device', user_id, expires_at FROM sessions WHERE user_id = 'owner'").run();
    await send(call, "POST", "/api/auth/logout");
    expect((await call("/api/owner/me")).status).toBe(401);
    expect(await count("sessions WHERE token_hash = 'another-device'")).toBe(1);
  });

  it("is closed to other sites, and MCP takes no login", async () => {
    const evil = { Origin: "https://evil.example" };
    expect((await send(anyone, "POST", "/api/auth/password/login", { id: "hana", password: "password1" }, evil)).status).toBe(403);
    expect((await send(call, "DELETE", "/api/owner/me", undefined, evil)).status).toBe(403);
    expect((await call("/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }, { appEnv: "production" })).status).toBe(401);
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
