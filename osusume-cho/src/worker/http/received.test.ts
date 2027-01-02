import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { insertPhoto, insertPlace, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

resetStorage();
/** owner が送る人、other が受け取る人 */
const sender = makeCall();
const viewer = makeCall(undefined, "other");
const nobody = makeCall(undefined, null);

const newLink = async (name: string, by = sender) => jsonOf<{ id: string; token: string }>(await send(by, "POST", "/api/owner/friends", { name }));
const change = (id: string, action: "revoke" | "reissue") => send(sender, "PATCH", `/api/owner/friends/${id}`, { action });
const receive = (token: string, by = viewer) => send(by, "POST", "/api/owner/received", { token });
const books = async (by = viewer) => (await jsonOf<{ books: { id: string; name: string; places: number; added: number; photoIds: string[] }[] }>(await by("/api/owner/received"))).books;
const linkOf = (id: string, by = viewer) => by(`/api/owner/received/${id}/link`);
const photo = (id: string, photoId: string, by = viewer) => by(`/api/owner/received/${id}/photos/${photoId}?size=small`);

/** 公開した場所2つ（写真あり）と、隠した場所・行きたい場所を持つ送る人 */
async function senderBook() {
  await env.DB.prepare("UPDATE users SET name = 'アリス' WHERE id = 'owner'").run();
  await insertPlace({ id: "one", name: "公開1", wentAt: "2026-01-01T00:00:00.000Z" });
  await insertPlace({ id: "two", name: "公開2", wentAt: "2026-02-01T00:00:00.000Z" });
  await insertPlace({ id: "hidden", name: "秘密", visibility: "private" });
  await insertPlace({ id: "want", name: "行きたい", status: "want" });
  await insertPhoto("ph-one", "one", 0);
  await insertPhoto("ph-two", "two", 0);
  await insertPhoto("ph-hidden", "hidden", 0);
}

describe("受け取った帳面", () => {
  it("shows the sender's name, the visible places only, and their photos; no link name and no token", async () => {
    await senderBook();
    const link = await newLink("ビール仲間");
    expect((await receive(link.token)).status).toBe(200);

    const res = await viewer("/api/owner/received");
    const text = await res.text();
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(JSON.parse(text).books).toEqual([{ id: link.id, name: "アリス", places: 2, added: 0, photoIds: ["ph-two", "ph-one"] }]);
    for (const secret of [link.token, "ビール", "hidden", "want", "秘密"]) expect(text).not.toContain(secret);

    expect((await photo(link.id, "ph-one")).status).toBe(200);
    expect((await photo(link.id, "ph-hidden")).status).toBe(404);
    expect(await jsonOf(await linkOf(link.id))).toEqual({ token: link.token });
  });

  it("does not store the token itself", async () => {
    await senderBook();
    const link = await newLink("a");
    await receive(link.token);
    const { results } = await env.DB.prepare("SELECT * FROM received_links").all();
    expect(results).toHaveLength(1);
    expect(JSON.stringify(results)).not.toContain(link.token);
  });

  it("counts places that became visible since the last open, and opening marks them seen", async () => {
    await senderBook();
    const link = await newLink("a");
    await receive(link.token);
    await insertPlace({ id: "three", name: "公開3" });
    await insertPlace({ id: "four", name: "秘密4", visibility: "private" });
    expect(await books()).toMatchObject([{ places: 3, added: 1 }]);
    // 隠してあった古い場所を公開しても、新着に数える
    await env.DB.prepare("UPDATE places SET visibility = 'friends' WHERE id = 'hidden'").run();
    expect(await books()).toMatchObject([{ places: 4, added: 2 }]);
    await receive(link.token);
    expect(await books()).toMatchObject([{ places: 4, added: 0 }]);
  });

  it("drops a revoked link at once: no name, count, photo or link", async () => {
    await senderBook();
    const link = await newLink("a");
    await receive(link.token);
    await change(link.id, "revoke");
    expect(await books()).toEqual([]);
    expect((await photo(link.id, "ph-one")).status).toBe(404);
    expect((await linkOf(link.id)).status).toBe(404);
    expect((await receive(link.token)).status).toBe(404);
  });

  it("does not hand the new token to someone who only had the old one", async () => {
    await senderBook();
    const link = await newLink("a");
    await receive(link.token);
    const reissued = await jsonOf<{ token: string }>(await change(link.id, "reissue"));
    expect(await books()).toEqual([]);
    expect((await linkOf(link.id)).status).toBe(404);
    // 新しいリンクを開けば、また並ぶ
    await receive(reissued.token);
    expect(await books()).toMatchObject([{ name: "アリス", places: 2 }]);
  });

  it("keeps one row per sender, falling back to the other link when the latest is stopped", async () => {
    await senderBook();
    const first = await newLink("a");
    const second = await newLink("b");
    await receive(first.token);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await receive(second.token);
    expect((await books()).map((b) => b.id)).toEqual([second.id]);
    await change(second.id, "revoke");
    expect((await books()).map((b) => b.id)).toEqual([first.id]);
  });

  it("does not remember my own link, and keeps each person's list to themselves", async () => {
    await senderBook();
    const link = await newLink("a");
    expect((await receive(link.token, sender)).status).toBe(200);
    expect(await books(sender)).toEqual([]);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM received_links").first<{ n: number }>())!.n).toBe(0);

    await receive(link.token);
    // 受け取っていない人（送った本人も）には、その id では何も返らない
    expect(await books(sender)).toEqual([]);
    expect((await linkOf(link.id, sender)).status).toBe(404);
    expect((await photo(link.id, "ph-one", sender)).status).toBe(404);
    for (const path of ["/api/owner/received", `/api/owner/received/${link.id}/link`, `/api/owner/received/${link.id}/photos/ph-one`]) {
      expect((await nobody(path)).status).toBe(401);
    }
    expect((await receive(link.token, nobody)).status).toBe(401);
  });

  it("can be removed by the person who received it, only for them", async () => {
    await senderBook();
    const first = await newLink("a");
    const second = await newLink("b");
    await receive(first.token);
    await receive(second.token);
    await send(sender, "DELETE", `/api/owner/received/${first.id}`);
    expect(await books()).toHaveLength(1);
    const [book] = await books();
    await send(viewer, "DELETE", `/api/owner/received/${book!.id}`);
    expect(await books()).toEqual([]);
  });
});
