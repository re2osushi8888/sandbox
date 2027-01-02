import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { insertPhoto, insertPlace, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

resetStorage();
/** owner が送る人、other が保存する人 */
const sender = makeCall();
const viewer = makeCall(undefined, "other");
const nobody = makeCall(undefined, null);

const share = async (listId: string) => (await jsonOf<{ token: string }>(await send(sender, "PUT", `/api/owner/lists/${listId}/link`))).token;
const stop = (listId: string) => send(sender, "DELETE", `/api/owner/lists/${listId}/link`);
const save = (token: string, who = viewer) => send(who, "POST", "/api/owner/saved", { token });
const saved = async (who = viewer) => (await jsonOf(await who("/api/owner/saved"))).lists;
const opened = async (listId: string) => jsonOf(await viewer(`/api/owner/saved/${listId}`));
const placeMemo = (listId: string, placeId: string, memo: string, who = viewer) => send(who, "PUT", `/api/owner/saved/${listId}/places/${placeId}/memo`, { memo });
const listMemo = (listId: string, memo: string, who = viewer) => send(who, "PUT", `/api/owner/saved/${listId}/memo`, { memo });

async function book() {
  await insertPlace({ id: "cafe", name: "喫茶", reason: "秘密の理由", sourceName: "秘密の人" });
  await insertPlace({ id: "want", name: "行きたい店", status: "want" });
  await insertPlace({ id: "hidden", name: "秘密の場所", visibility: "private" });
  for (const id of ["cafe", "want", "hidden"]) await insertPhoto(`photo-of-${id}`, id, 0);
  await send(sender, "PATCH", "/api/owner/me", { name: "アリス" });
  const { id: listId } = await jsonOf<{ id: string }>(await send(sender, "POST", "/api/owner/lists", { name: "東京", placeIds: ["cafe", "want", "hidden"] }));
  return { listId, token: await share(listId) };
}

/** 保存して、場所とリストにメモを書く */
async function memoed() {
  const made = await book();
  await save(made.token);
  await placeMemo(made.listId, "cafe", "自分のメモ: 窓ぎわ");
  await listMemo(made.listId, "自分のメモ: 春に行く");
  return made;
}

describe("保存する", () => {
  it("needs a login, and refuses my own list and dead links", async () => {
    const { token } = await book();
    expect((await save(token, nobody)).status).toBe(401);
    expect((await save(token, sender)).status).toBe(404);
    expect((await save("no-such-token")).status).toBe(404);
    expect(await saved()).toEqual([]);
  });

  it("tells the opener only about themselves", async () => {
    const { token } = await book();
    const who = async (call: typeof viewer) => jsonOf(await call(`/api/l/${token}/viewer`));
    expect(await who(nobody)).toEqual({ userId: null, own: false, saved: false });
    expect(await who(sender)).toEqual({ userId: "owner", own: true, saved: false });
    expect(await who(viewer)).toEqual({ userId: "other", own: false, saved: false });
    await save(token);
    expect(await who(viewer)).toMatchObject({ saved: true });
    expect((await nobody("/api/l/no-such-token/viewer")).status).toBe(404);
  });

  it("is a live reference with the same stripping as the link", async () => {
    const { listId, token } = await book();
    expect(await jsonOf(await save(token))).toEqual({ listId });
    expect(await saved()).toEqual([{ listId, memos: 0, live: { name: "東京", ownerName: "アリス", places: 2, photoIds: ["photo-of-cafe", "photo-of-want"] } }]);

    await send(sender, "PATCH", "/api/owner/places/cafe", { name: "喫茶 改" });
    const text = await (await viewer(`/api/owner/saved/${listId}`)).text();

    expect(JSON.parse(text).book.places.map((p: { name: string }) => p.name)).toEqual(["喫茶 改", "行きたい店"]);
    expect(text).not.toContain("秘密");
    expect((await viewer(`/api/owner/saved/${listId}/photos/photo-of-cafe`)).status).toBe(200);
    expect((await viewer(`/api/owner/saved/${listId}/photos/photo-of-hidden`)).status).toBe(404);
    // 保存していない人には、id を知っていても何も無い
    expect((await sender(`/api/owner/saved/${listId}`)).status).toBe(404);
    expect((await sender(`/api/owner/saved/${listId}/photos/photo-of-cafe`)).status).toBe(404);
    // 受け取った帳面（人ごと）には並ばない
    expect((await jsonOf(await viewer("/api/owner/received"))).books).toEqual([]);
  });
});

describe("自分のメモは、書いた人にしか見えない", () => {
  it("is not visible to the sender, other people, logged-out openers or MCP", async () => {
    const { listId, token } = await memoed();

    for (const [call, path] of [
      [sender, "/api/owner/places"], [sender, "/api/owner/lists"], [sender, "/api/owner/list-links"], [sender, "/api/owner/saved"],
      [sender, `/api/l/${token}/book`], [sender, `/api/l/${token}/viewer`], [nobody, `/api/l/${token}/book`], [nobody, `/api/l/${token}/viewer`], [nobody, `/api/l/${token}/copies`],
    ] as const) {
      const text = await (await call(path)).text();
      expect(text, path).not.toContain("自分のメモ");
    }
    const mcp = await send(sender, "POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_places", arguments: {} } });
    expect(await mcp.text()).not.toContain("自分のメモ");
    // ほかの人は、書き換えることも、消すこともできない
    expect((await listMemo(listId, "書き換え", sender)).status).toBe(404);
    expect((await placeMemo(listId, "cafe", "", sender)).status).toBe(404);
    await send(sender, "DELETE", `/api/owner/saved/${listId}`);

    expect(await opened(listId)).toMatchObject({ memo: "自分のメモ: 春に行く", placeMemos: [{ placeId: "cafe", name: "喫茶", memo: "自分のメモ: 窓ぎわ" }] });
  });

  it("takes memos only for places that can be seen, and an empty memo deletes", async () => {
    const { listId, token } = await book();
    expect((await placeMemo(listId, "cafe", "保存の前")).status).toBe(404);
    await save(token);
    expect((await placeMemo(listId, "hidden", "見えない場所")).status).toBe(404);
    expect((await placeMemo(listId, "cafe", "あ".repeat(2001))).status).toBe(400);

    await placeMemo(listId, "cafe", "一度書く");
    await placeMemo(listId, "cafe", "  ");

    expect((await opened(listId)).placeMemos).toEqual([]);
  });

  it("carries my memo into the note of the want I add", async () => {
    const { listId, token } = await memoed();

    const fromSaved = await jsonOf(await send(viewer, "POST", "/api/owner/places/copies", { savedListId: listId, placeId: "cafe" }));
    expect(fromSaved.place).toMatchObject({ status: "want", note: "自分のメモ: 窓ぎわ", sourceName: "アリス" });
    await placeMemo(listId, "want", "リンクからでも");
    const fromLink = await jsonOf(await send(viewer, "POST", "/api/owner/places/copies", { listToken: token, placeId: "want" }));
    expect(fromLink.place.note).toBe("リンクからでも");

    expect((await send(sender, "POST", "/api/owner/places/copies", { savedListId: listId, placeId: "cafe" })).status).toBe(404);
    expect((await send(viewer, "POST", "/api/owner/places/copies", { savedListId: listId, placeId: "hidden" })).status).toBe(404);
  });
});

describe("送った人が止める・消すと、残るのは自分のメモと場所の名前だけ", () => {
  it.each([
    ["stops the link", (listId: string) => stop(listId)],
    ["deletes the list", (listId: string) => send(sender, "DELETE", `/api/owner/lists/${listId}`)],
    ["deletes the account", () => send(sender, "DELETE", "/api/owner/me")],
  ])("when the sender %s", async (_, act) => {
    const { listId } = await memoed();

    await act(listId);

    expect(await saved()).toEqual([{ listId, memos: 2, live: null }]);
    const text = await (await viewer(`/api/owner/saved/${listId}`)).text();
    expect(JSON.parse(text)).toEqual({ book: null, memo: "自分のメモ: 春に行く", placeMemos: [{ placeId: "cafe", name: "喫茶", memo: "自分のメモ: 窓ぎわ" }], copiedIds: [] });
    for (const gone of ["東京", "アリス", "photo", "行きたい店"]) expect(text).not.toContain(gone);
    expect((await viewer(`/api/owner/saved/${listId}/photos/photo-of-cafe`)).status).toBe(404);
    expect((await send(viewer, "POST", "/api/owner/places/copies", { savedListId: listId, placeId: "cafe" })).status).toBe(404);
    // 書き足すことはできず、消すことはできる
    expect((await placeMemo(listId, "cafe", "書き足し")).status).toBe(404);
    expect((await listMemo(listId, "書き足し")).status).toBe(404);
    expect((await placeMemo(listId, "cafe", "")).status).toBe(200);
    expect((await listMemo(listId, "")).status).toBe(200);
    expect(await saved()).toEqual([{ listId, memos: 0, live: null }]);
  });

  it("keeps the memo of a removed place while the list lives on", async () => {
    const { listId } = await memoed();

    await send(sender, "DELETE", "/api/owner/places/cafe");

    const after = await opened(listId);
    expect(after.book.places.map((p: { id: string }) => p.id)).toEqual(["want"]);
    expect(after.placeMemos).toEqual([{ placeId: "cafe", name: "喫茶", memo: "自分のメモ: 窓ぎわ" }]);
  });

  it("reconnects the memos when a new link of the same list is saved", async () => {
    const { listId, token } = await memoed();
    await stop(listId);
    const next = await share(listId);

    // 新しいリンクを持っていない間は、見えないまま
    expect((await opened(listId)).book).toBeNull();
    expect((await save(token)).status).toBe(404);
    // 新しいリンクの画面では、まだ保存していないことになる（もう一度保存できる）
    expect(await (await send(viewer, "GET", `/api/l/${next}/viewer`)).json()).toMatchObject({ saved: false });
    await save(next);
    expect(await (await send(viewer, "GET", `/api/l/${next}/viewer`)).json()).toMatchObject({ saved: true });

    const after = await opened(listId);
    expect(after.book.places).toHaveLength(2);
    expect(after).toMatchObject({ memo: "自分のメモ: 春に行く", placeMemos: [{ placeId: "cafe" }] });
  });
});

describe("外す・退会する", () => {
  it("removes the saved list with its memos", async () => {
    const { listId } = await memoed();
    expect((await send(viewer, "DELETE", `/api/owner/saved/${listId}`)).status).toBe(200);
    expect(await saved()).toEqual([]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM saved_place_memos").first()).toEqual({ n: 0 });
  });

  it("removes my saves and memos with my account", async () => {
    await memoed();
    expect((await send(viewer, "DELETE", "/api/owner/me")).status).toBe(200);
    for (const table of ["saved_lists", "saved_place_memos"]) expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first(), table).toEqual({ n: 0 });
  });
});
