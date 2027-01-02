import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { insertPhoto, insertPlace, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

resetStorage();
const call = makeCall();
const anyone = makeCall(undefined, null);
const other = makeCall(undefined, "other");

const newList = async (name: string, placeIds: string[]) => (await jsonOf<{ id: string }>(await send(call, "POST", "/api/owner/lists", { name, placeIds }))).id;
const share = async (listId: string) => (await jsonOf<{ token: string }>(await send(call, "PUT", `/api/owner/lists/${listId}/link`))).token;
const stop = (listId: string) => send(call, "DELETE", `/api/owner/lists/${listId}/link`);
const bookOf = (token: string) => anyone(`/api/l/${token}/book`);

/** 公開・自分だけ・行きたい・ほかのリスト・リストに無い場所（行った・行きたい）を1つずつ。写真はどれにも1枚 */
async function book() {
  await insertPlace({ id: "first", name: "一番目", reason: "秘密の理由", sourceName: "秘密の人", address: "東京都千代田区秘密町1-1" });
  await insertPlace({ id: "second", name: "二番目" });
  await insertPlace({ id: "secret-went", name: "秘密の行った場所", visibility: "private" });
  await insertPlace({ id: "wanted", name: "三番目", status: "want", note: "海が見える", reason: "秘密の理由", sourceName: "秘密の人", address: "神奈川県鎌倉市秘密町2-2" });
  await insertPlace({ id: "secret-want", name: "秘密のリスト外の行きたい場所", status: "want" });
  await insertPlace({ id: "secret-unlisted", name: "秘密のリスト外の場所" });
  await insertPlace({ id: "secret-elsewhere", name: "秘密のほかのリストの場所" });
  for (const id of ["first", "second", "wanted", "secret-went", "secret-want", "secret-unlisted", "secret-elsewhere"]) await insertPhoto(`photo-of-${id}`, id, 0);
  await env.DB.prepare("INSERT INTO place_tags (place_id, kind, name) VALUES ('secret-unlisted', 'genre', '秘密のタグ')").run();
  const listId = await newList("東京", ["second", "secret-went", "wanted", "first"]);
  const otherList = await newList("秘密のほかのリスト", ["secret-elsewhere", "first"]);
  await send(call, "PATCH", "/api/owner/me", { name: "アリス" });
  return { listId, otherList, token: await share(listId) };
}

describe("リストのリンクで見えるのは、そのリストの公開した場所と「行きたい」だけ", () => {
  it("returns the title, the sender and only the visible places of that list (wants marked), in list order, without login", async () => {
    const { listId, otherList, token } = await book();

    const res = await bookOf(token);
    const text = await res.text();
    const body = JSON.parse(text);

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(Object.keys(body).sort()).toEqual(["lists", "ownerName", "places"]);
    expect(body.ownerName).toBe("アリス");
    expect(body.lists).toEqual([{ id: listId, name: "東京", placeIds: ["second", "wanted", "first"] }]);
    expect(body.places.map((p: { id: string; want?: true }) => [p.id, p.want ?? false])).toEqual([["second", false], ["wanted", true], ["first", false]]);
    // 「行きたい」は、名前・エリア・タグ・写真・位置・一言まで。理由と「教えてくれた人」は下の "秘密" で確かめる
    expect(body.places[1]).toMatchObject({ name: "三番目", note: "海が見える", area: "千代田区", city: "鎌倉市", visitedMonth: null, photoIds: ["photo-of-wanted"] });
    for (const key of ["reason", "sourceName", "address", "status", "visibility"]) expect(Object.keys(body.places[1]), key).not.toContain(key);
    for (const secret of ["秘密", "secret", otherList]) expect(text).not.toContain(secret);
  });

  it("serves the photos of those places only; another list's and hidden photos look like unknown ones", async () => {
    const { token } = await book();
    const unknown = await anyone(`/api/l/${token}/photos/no-such-photo`);
    expect(unknown.status).toBe(404);
    const unknownBody = await unknown.text();

    for (const id of ["first", "second", "wanted"]) expect((await anyone(`/api/l/${token}/photos/photo-of-${id}`)).status, id).toBe(200);
    for (const id of ["secret-went", "secret-want", "secret-unlisted", "secret-elsewhere"]) {
      const res = await anyone(`/api/l/${token}/photos/photo-of-${id}`);
      expect(res.status, id).toBe(404);
      expect(await res.text(), id).toBe(unknownBody);
    }
  });

  it("does not open the rest of the book with this token", async () => {
    const { token } = await book();
    for (const path of [`/api/b/${token}/book`, `/api/b/${token}/photos/photo-of-first`, "/api/owner/places", "/api/book"]) {
      expect((await anyone(path)).status, path).toBeGreaterThanOrEqual(401);
    }
  });

  it("recomputes on every request", async () => {
    const { listId, token } = await book();
    await send(call, "PATCH", "/api/owner/places/second", { visibility: "private" });
    await send(call, "PATCH", "/api/owner/places/secret-went", { name: "公開にした場所", visibility: "friends" });
    await send(call, "PATCH", `/api/owner/lists/${listId}`, { name: "東京 改" });

    const body = await jsonOf(await bookOf(token));

    expect(body.lists[0].name).toBe("東京 改");
    expect(body.places.map((p: { id: string }) => p.id)).toEqual(["secret-went", "wanted", "first"]);
    expect((await anyone(`/api/l/${token}/photos/photo-of-second`)).status).toBe(404);
  });

  it("answers a list with nothing visible like a link that does not exist", async () => {
    const { token } = await book();
    await send(call, "PATCH", "/api/owner/places/first", { visibility: "private" });
    await send(call, "PATCH", "/api/owner/places/second", { visibility: "private" });
    await send(call, "DELETE", "/api/owner/places/wanted");
    const unknown = await bookOf("no-such-token");
    const res = await bookOf(token);
    expect([res.status, await res.text()]).toEqual([404, await unknown.text()]);
  });
});

describe("「行きたい」を見せるのは、リストのリンクだけ", () => {
  it("keeps wants out of the friend book, its lists and photos", async () => {
    await book();
    const friend = (await jsonOf(await send(call, "POST", "/api/owner/friends", { name: "友達" }))) as { token: string };

    const res = await anyone(`/api/b/${friend.token}/book`);
    const text = await res.text();
    const body = JSON.parse(text);

    // /b/:token?l= は、この lists から1つを選んで見せる
    expect(body.lists.map((l: { placeIds: string[] }) => l.placeIds).sort()).toEqual([["second", "first"], ["secret-elsewhere", "first"]].sort());
    for (const hidden of ["wanted", "三番目", "海が見える", '"want"']) expect(text).not.toContain(hidden);
    expect((await anyone(`/api/b/${friend.token}/photos/photo-of-wanted`)).status).toBe(404);
    expect((await send(other, "POST", "/api/owner/places/copies", { token: friend.token, placeId: "wanted" })).status).toBe(404);
  });

  it("lets a logged-in person copy a listed want, without the reason or who recommended it", async () => {
    const { token } = await book();
    const added = await jsonOf(await send(other, "POST", "/api/owner/places/copies", { listToken: token, placeId: "wanted" }));
    expect(added.place).toMatchObject({ status: "want", name: "三番目", reason: "海が見える", sourceName: "アリス" });
    expect(JSON.stringify(added)).not.toContain("秘密");
  });
});

describe("1つのリストに1本。止める・消すと使えなくなる", () => {
  it("gives the same link again, and a new token after stopping", async () => {
    const { listId, token } = await book();
    expect(await share(listId)).toBe(token);
    expect(token.length).toBeGreaterThanOrEqual(32);

    expect((await stop(listId)).status).toBe(200);
    expect((await stop(listId)).status).toBe(200);
    const unknown = await bookOf("no-such-token");
    const unknownBody = await unknown.text();
    for (const path of ["book", "copies", "photos/photo-of-first"]) {
      const res = await anyone(`/api/l/${token}/${path}`);
      expect([res.status, await res.text()], path).toEqual([404, unknownBody]);
    }

    const next = await share(listId);
    expect(next).not.toBe(token);
    expect((await bookOf(next)).status).toBe(200);
    expect((await bookOf(token)).status).toBe(404);
  });

  it("dies with the list", async () => {
    const { listId, token } = await book();
    await send(call, "DELETE", `/api/owner/lists/${listId}`);
    expect((await bookOf(token)).status).toBe(404);
    expect((await jsonOf(await call("/api/owner/list-links"))).links).toEqual([]);
  });

  it("dies with the account", async () => {
    const { token } = await book();
    expect((await send(call, "DELETE", "/api/owner/me")).status).toBe(200);
    expect((await bookOf(token)).status).toBe(404);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM list_links").first()).toEqual({ n: 0 });
  });

  it("cannot be made, stopped or listed for someone else's list", async () => {
    const { listId, token } = await book();

    expect((await send(other, "PUT", `/api/owner/lists/${listId}/link`)).status).toBe(404);
    expect((await send(other, "DELETE", `/api/owner/lists/${listId}/link`)).status).toBe(404);
    expect((await jsonOf(await other("/api/owner/list-links"))).links).toEqual([]);
    expect((await send(anyone, "PUT", `/api/owner/lists/${listId}/link`)).status).toBe(401);

    expect((await bookOf(token)).status).toBe(200);
    expect((await jsonOf(await call("/api/owner/list-links"))).links).toEqual([{ listId, token, createdAt: expect.any(String) }]);
  });
});

describe("ログインしている人は「行きたい」に足せる", () => {
  it("copies a visible place of the list, and refuses hidden ones, other lists and my own link", async () => {
    const { token } = await book();
    const copy = (who: typeof call, placeId: string) => send(who, "POST", "/api/owner/places/copies", { listToken: token, placeId });

    expect(await jsonOf(await other(`/api/l/${token}/copies`))).toEqual({ canCopy: true, copiedIds: [] });
    expect(await jsonOf(await anyone(`/api/l/${token}/copies`))).toEqual({ canCopy: false, copiedIds: [] });
    expect(await jsonOf(await call(`/api/l/${token}/copies`))).toEqual({ canCopy: false, copiedIds: [] });

    for (const id of ["secret-went", "secret-want", "secret-unlisted", "secret-elsewhere"]) expect((await copy(other, id)).status, id).toBe(404);
    expect((await copy(call, "first")).status).toBe(404);

    const added = await copy(other, "first");
    expect(added.status).toBe(201);
    expect((await jsonOf(added)).place).toMatchObject({ status: "want", visibility: "private", name: "一番目", sourceName: "アリス" });
    expect((await jsonOf(await other(`/api/l/${token}/copies`))).copiedIds).toEqual(["first"]);
    // 受け取った帳面（「友達」タブ）には並ばない
    expect((await jsonOf(await other("/api/owner/received"))).books).toEqual([]);
  });
});
