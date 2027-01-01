import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { insertPhoto, insertPlace, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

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

  it("hides the reason, the source, the exact address, other friends and the hidden members of a list", async () => {
    await insertPlace({ id: "open", name: "公開", reason: "秘密の理由", sourceName: "秘密の人", address: "東京都千代田区秘密町1-1" });
    await insertPlace({ id: "secret-went", name: "秘密の行った場所", visibility: "private" });
    await insertPlace({ id: "secret-want", name: "秘密の行きたい場所", status: "want" });
    await insertPlace({ id: "secret-other", name: "秘密のほかの人の場所", userId: "other" });
    await send(call, "POST", "/api/owner/lists", { name: "混ざったリスト", placeIds: ["secret-went", "open"] });
    await send(call, "POST", "/api/owner/lists", { name: "秘密のリスト", placeIds: ["secret-went"] });
    const viewer = await newFriendLink("秘密の見る人");
    const other = await newFriendLink("秘密のほかの友達");

    for (const path of ["/api/book", `/api/b/${viewer.token}/book`]) {
      const text = await (await call(path)).text();
      const book = JSON.parse(text);
      expect(Object.keys(book).sort(), path).toEqual(["lists", "ownerName", "places"]);
      expect(book.places.map((p: { id: string }) => p.id), path).toEqual(["open"]);
      expect(book.lists, path).toEqual([{ id: expect.any(String), name: "混ざったリスト", placeIds: ["open"] }]);
      for (const secret of ["秘密", "secret", viewer.id, viewer.token, other.id, other.token]) expect(text, path).not.toContain(secret);
    }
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

describe("友達の場所を、自分の「行きたい」に足す", () => {
  // 帳面の持ち主は owner、リンクを開いて足す人は other
  const viewer = makeCall(undefined, "other");
  const copy = (token: string, placeId: string, as = viewer) => send(as, "POST", "/api/owner/places/copies", { token, placeId });
  const wants = async () => (await jsonOf(await viewer("/api/owner/places"))).places;

  it("copies only what the friend page shows, as a private want", async () => {
    await send(call, "PATCH", "/api/owner/me", { name: "アリス" });
    await insertPlace({ id: "theirs", name: "喫茶", note: "窓ぎわがいい", address: "東京都千代田区秘密町1-1", reason: "秘密の理由", sourceName: "秘密の人", googleUrl: "https://maps.app.goo.gl/abc" });
    await insertPhoto("photo", "theirs", 0);
    await env.DB.prepare("INSERT INTO place_tags (place_id, kind, name) VALUES ('theirs', 'genre', 'カフェ'), ('theirs', 'scene', 'デート')").run();
    const { token } = await newFriendLink();

    const res = await copy(token, "theirs");

    expect(res.status).toBe(201);
    const { added, place } = await jsonOf(res);
    expect(added).toBe(true);
    expect(place).toEqual({
      id: expect.any(String), status: "want", visibility: "private", name: "喫茶", note: "", reason: "窓ぎわがいい", sourceName: "アリス", lat: 35.68, lon: 139.76,
      area: "千代田区", pref: "東京都", city: "千代田区", address: "東京都千代田区", visitedMonth: null, tags: { genre: ["カフェ"], scene: ["デート"] }, photoIds: [],
      mapsUrl: "https://maps.app.goo.gl/abc", createdAt: expect.any(String),
    });
    expect(place.id).not.toBe("theirs");
    expect(await wants()).toEqual([place]);
    // 画面に出ないところ（表の行）にも、細かい住所や理由を残さない
    const { results } = await env.DB.prepare("SELECT * FROM places WHERE user_id = 'other'").all();
    expect(JSON.stringify(results)).not.toContain("秘密");
  });

  it("leaves the source empty when the book has no name", async () => {
    await insertPlace({ id: "theirs" });
    const { token } = await newFriendLink();
    expect((await jsonOf(await copy(token, "theirs"))).place).toMatchObject({ sourceName: null, address: null });
  });

  it("refuses hidden places, other people's places and dead links exactly like an unknown link", async () => {
    await insertPlace({ id: "open" });
    await insertPlace({ id: "hidden", visibility: "private" });
    await insertPlace({ id: "want", status: "want" });
    await insertPlace({ id: "mine", userId: "other" });
    const live = await newFriendLink("生きてる");
    const revoked = await newFriendLink("止めた");
    await send(call, "PATCH", `/api/owner/friends/${revoked.id}`, { action: "revoke" });
    const unknown = await viewer("/api/b/does-not-exist/book");
    const expected = [unknown.status, await unknown.text()];
    expect(expected).toEqual([404, '{"error":"not_found"}']);

    for (const [token, id] of [[live.token, "hidden"], [live.token, "want"], [live.token, "mine"], [live.token, "nothing"], [revoked.token, "open"], ["does-not-exist", "open"]] as const) {
      const res = await copy(token, id);
      expect([res.status, await res.text()], id).toEqual(expected);
    }
    // 自分のリンクからは足せない
    expect((await copy(live.token, "open", call)).status).toBe(404);
    expect((await wants()).map((p: { id: string }) => p.id)).toEqual(["mine"]);
  });

  it("adds a place once, even when asked twice at the same time, and again after the copy is deleted", async () => {
    await insertPlace({ id: "theirs", name: "喫茶" });
    const { token } = await newFriendLink();

    const both = await Promise.all([copy(token, "theirs"), copy(token, "theirs")]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 201]);
    const [one, two] = await Promise.all(both.map((res) => jsonOf(res)));
    expect(one.place).toEqual(two.place);

    // 名前を変えても、「行った」にしても、同じ場所だと分かる
    await send(viewer, "PATCH", `/api/owner/places/${one.place.id}`, { name: "自分で変えた名前", status: "went" });
    expect(await jsonOf(await copy(token, "theirs"))).toMatchObject({ added: false, place: { id: one.place.id, name: "自分で変えた名前", status: "went" } });
    expect(await wants()).toHaveLength(1);

    await send(viewer, "DELETE", `/api/owner/places/${one.place.id}`);
    expect((await copy(token, "theirs")).status).toBe(201);
    expect(await wants()).toHaveLength(1);
  });

  it("tells the book's owner nothing, and keeps the copy when the original is hidden or deleted", async () => {
    await insertPlace({ id: "theirs" });
    const { token } = await newFriendLink();
    const ownerSees = () => Promise.all(["/api/owner/places", "/api/owner/friends", "/api/owner/lists", "/api/owner/questions", "/api/owner/me", "/api/book", `/api/b/${token}/copies`].map(async (path) => (await call(path)).text()));
    const before = await ownerSees();

    await copy(token, "theirs");

    expect(await ownerSees()).toEqual(before);
    await send(call, "DELETE", "/api/owner/places/theirs");
    expect(await wants()).toHaveLength(1);
    // 元が消えたことは、足した場所の一覧からは分からない
    expect(await jsonOf(await viewer(`/api/b/${token}/copies`))).toEqual({ canCopy: true, copiedIds: ["theirs"] });
  });

  it("says who can add without ever answering 401", async () => {
    await insertPlace({ id: "theirs" });
    const { id, token } = await newFriendLink();
    const ask = async (as: typeof call, init?: RequestInit) => {
      const res = await as(`/api/b/${token}/copies`, init);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      return [res.status, await res.json()];
    };
    const no = [200, { canCopy: false, copiedIds: [] }];

    expect(await ask(makeCall(undefined, null))).toEqual(no);
    expect(await ask(call, { headers: { Cookie: "osusume_session=expired" } })).toEqual(no);
    expect(await ask(call)).toEqual(no);
    expect(await ask(viewer)).toEqual([200, { canCopy: true, copiedIds: [] }]);
    await copy(token, "theirs");
    expect(await ask(viewer)).toEqual([200, { canCopy: true, copiedIds: ["theirs"] }]);

    await send(call, "PATCH", `/api/owner/friends/${id}`, { action: "revoke" });
    expect((await viewer(`/api/b/${token}/copies`)).status).toBe(404);
  });
});
