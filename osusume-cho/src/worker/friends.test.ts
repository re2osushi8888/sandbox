import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { insertPhoto, insertPlace, jsonOf, makeCall, resetStorage, send } from "./testing/helpers";

resetStorage();
const call = makeCall();

async function newFriendLink(name = "友達") {
  return jsonOf<{ id: string; token: string }>(await send(call, "POST", "/api/owner/friends", { name }));
}

describe("友達に見せる範囲（行った かつ 友達みんな）", () => {
  it("returns only went+friends places, newest went_at first, with exactly the friend keys", async () => {
    await insertPlace({ id: "old", name: "古い公開", wentAt: "2026-01-01T00:00:00.000Z" });
    await insertPlace({ id: "new", name: "新しい公開", wentAt: "2026-02-01T00:00:00.000Z", address: "東京都千代田区1-1" });
    await insertPlace({ id: "hidden", name: "秘密の行った場所", visibility: "private" });
    await insertPlace({ id: "want", name: "秘密の行きたい場所", status: "want", reason: "秘密の理由", sourceName: "秘密の人" });
    await insertPhoto("p2", "new", 1);
    await insertPhoto("p1", "new", 0);
    await env.DB.prepare(
      "INSERT INTO place_tags (place_id, kind, name) VALUES ('new', 'genre', 'カフェ'), ('new', 'scene', 'デート')",
    ).run();

    const res = await call("/api/book");
    const text = await res.text();
    const { places } = JSON.parse(text);

    expect(res.status).toBe(200);
    for (const secret of ["秘密の", "東京都千代田区1-1"]) expect(text).not.toContain(secret);
    expect(places.map((p: { id: string }) => p.id)).toEqual(["new", "old"]);
    expect(Object.keys(places[0]).sort()).toEqual(
      ["area", "city", "id", "lat", "lon", "mapsUrl", "name", "note", "photoIds", "pref", "tags", "visitedMonth"].sort(),
    );
    expect(places[0]).toMatchObject({
      note: "新しい公開のメモ",
      visitedMonth: "2026-10",
      pref: "東京都",
      city: "千代田区",
      tags: { genre: ["カフェ"], scene: ["デート"] },
      photoIds: ["p1", "p2"],
    });
  });

  it("builds an https google maps link from name and coordinates when none is stored", async () => {
    await insertPlace({ id: "a", name: "Cafe A" });
    await insertPlace({ id: "b", name: "Cafe B", googleUrl: "https://maps.app.goo.gl/abc" });
    const { places } = await jsonOf(await call("/api/book"));
    const urls = Object.fromEntries(places.map((p: { id: string; mapsUrl: string }) => [p.id, p.mapsUrl]));
    expect(urls.b).toBe("https://maps.app.goo.gl/abc");
    expect(urls.a).toMatch(/^https:\/\/www\.google\.com\/maps\/search\/Cafe%20A\/@35\.68,139\.76/);
  });

  it("serves the same places through the friend link, the owner's preview and the photos", async () => {
    await insertPlace({ id: "open", name: "公開" });
    await insertPlace({ id: "hidden", name: "非公開", visibility: "private" });
    await insertPhoto("photo-open", "open", 0);
    await insertPhoto("photo-hidden", "hidden", 0);
    const { token } = await newFriendLink();

    const preview = await jsonOf(await call("/api/book"));
    const viaLink = await jsonOf(await call(`/api/b/${token}/book`));
    expect(viaLink).toEqual(preview);

    for (const path of ["/api/photos", `/api/b/${token}/photos`]) {
      expect((await call(`${path}/photo-open`)).status).toBe(200);
      expect((await call(`${path}/photo-hidden`)).status).toBe(404);
    }
  });

  it("sets Cache-Control: private, max-age=3600 on photos served through a friend link", async () => {
    await insertPlace({ id: "open", name: "公開" });
    await insertPhoto("photo-open", "open", 0, [255, 216, 255]);
    const { token } = await newFriendLink();

    const res = await call(`/api/b/${token}/photos/photo-open`);

    expect(res.headers.get("Cache-Control")).toBe("private, max-age=3600");
    expect(res.headers.get("Content-Type")).toBe("image/jpeg");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([255, 216, 255]));
  });

  it("does not let the browser keep a stale book after a link is revoked", async () => {
    const { token } = await newFriendLink();
    expect((await call(`/api/b/${token}/book`)).headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("止めた・期限切れ・存在しない・非公開は、どれも同じ 404", () => {
  it("answers revoked, unknown and malformed friend tokens identically", async () => {
    await insertPlace({ id: "open", name: "公開" });
    await insertPhoto("photo-open", "open", 0);
    const live = await newFriendLink("生きてる");
    const revoked = await newFriendLink("止めた");
    await send(call, "PATCH", `/api/owner/friends/${revoked.id}`, { action: "revoke" });

    const reference = await call("/api/b/does-not-exist/book");
    expect(reference.status).toBe(404);
    const referenceBody = await reference.text();

    for (const path of [
      `/api/b/${revoked.token}/book`,
      `/api/b/${revoked.token}/photos/photo-open`,
      "/api/b/x/photos/photo-open",
      `/api/b/${live.token}/photos/does-not-exist`,
      "/api/photos/does-not-exist",
    ]) {
      const res = await call(path);
      expect(res.status, path).toBe(404);
      expect(await res.text(), path).toBe(referenceBody);
      expect([...res.headers].sort(), path).toEqual([...reference.headers].sort());
    }
    expect((await call(`/api/b/${live.token}/book`)).status).toBe(200);
  });

  it("answers a private place's photo exactly like an unknown id", async () => {
    await insertPlace({ id: "hidden", name: "非公開", visibility: "private" });
    await insertPhoto("photo-hidden", "hidden", 0);
    await insertPlace({ id: "want", name: "行きたい", status: "want" });
    await insertPhoto("photo-want", "want", 0);

    const unknown = await call("/api/photos/does-not-exist");
    for (const id of ["photo-hidden", "photo-want"]) {
      const res = await call(`/api/photos/${id}`);
      expect(res.status).toBe(404);
      expect(await res.text()).toBe(await unknown.clone().text());
      expect([...res.headers]).toEqual([...unknown.headers]);
    }
  });
});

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

describe("APP_ENV が決まった値でなければ閉じる", () => {
  it.each([undefined, "", "staging"])("returns 403 on every route (APP_ENV=%j)", async (appEnv) => {
    await insertPlace({ id: "open", name: "公開" });
    await insertPhoto("photo-open", "open", 0);
    const { token } = await newFriendLink();

    const routes: [string, string][] = [
      ["GET", "/api/book"],
      ["GET", "/api/photos/photo-open"],
      ["GET", `/api/b/${token}/book`],
      ["GET", `/api/b/${token}/photos/photo-open`],
      ["GET", "/api/owner/places"],
      ["POST", "/api/owner/places"],
      ["GET", "/api/owner/friends"],
      ["GET", "/api/q/anything"],
      ["POST", "/mcp"],
    ];
    for (const [method, path] of routes) {
      const res = await call(path, { method, headers: { "Content-Type": "application/json" }, body: method === "POST" ? "{}" : undefined }, { appEnv });
      expect(res.status, path).toBe(403);
      expect(await res.text(), path).not.toContain("公開");
    }
  });
});

describe("places table", () => {
  it("rejects a want place that is visible to friends", async () => {
    await expect(insertPlace({ id: "x", name: "公開の行きたい", status: "want", visibility: "friends" })).rejects.toThrow(
      /CHECK constraint failed/,
    );
    const { results } = await env.DB.prepare("SELECT id FROM places").all();
    expect(results).toEqual([]);
  });

  it("rejects a token shorter than 128 bits", async () => {
    await expect(
      env.DB.prepare("INSERT INTO friends (id, user_id, name, token, created_at) VALUES ('f', 'owner', 'x', 'short', 'now')").run(),
    ).rejects.toThrow(/CHECK constraint failed/);
  });
});
