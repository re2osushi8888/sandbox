import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { insertPhoto, insertPlace, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";
import { SHELL } from "../testing/assets";

resetStorage();
const call = makeCall();
const anyone = makeCall(undefined, null);

const newList = async (name: string, placeIds: string[]) => (await jsonOf<{ id: string }>(await send(call, "POST", "/api/owner/lists", { name, placeIds }))).id;
const share = async (listId: string) => (await jsonOf<{ token: string }>(await send(call, "PUT", `/api/owner/lists/${listId}/link`))).token;

const HOSTILE = '</script><script>alert(1)</script> $& $\' <!-- \u2028\u2029';

async function book() {
  await insertPlace({ id: "first", name: HOSTILE, reason: "秘密の理由", sourceName: "秘密の人", address: "東京都千代田区秘密町1-1" });
  await insertPlace({ id: "secret-went", name: "秘密の行った場所", visibility: "private" });
  await insertPlace({ id: "wanted", name: "行きたい", status: "want", reason: "秘密の理由", sourceName: "秘密の人" });
  await insertPlace({ id: "secret-waiting", name: "秘密の確認待ち" });
  await insertPlace({ id: "secret-elsewhere", name: "秘密のほかのリストの場所" });
  for (const id of ["first", "secret-went", "wanted", "secret-waiting", "secret-elsewhere"]) await insertPhoto(`photo-of-${id}`, id, 0);
  const listId = await newList("東京", ["first", "secret-went", "wanted"]);
  // AI がリストに入れて、まだ確認していないもの。本人が確かめるまで、リンクからは見えない
  await env.DB.prepare("INSERT INTO list_proposals (list_id, place_id, ai_name, created_at) VALUES (?, 'secret-waiting', 'ai', '2026-01-01T00:00:00.000Z')").bind(listId).run();
  await newList("秘密のほかのリスト", ["secret-elsewhere", "first"]);
  await send(call, "PATCH", "/api/owner/me", { name: "アリス" });
  return { listId, token: await share(listId) };
}

const embedded = (html: string) => JSON.parse(/<script type="application\/json" id="first-data">([\s\S]*?)<\/script>/.exec(html)![1]!);

describe("送られたリンクの HTML に入る最初の返事", () => {
  it("is exactly what the JSON route answers, with nothing hidden, and is not stored anywhere", async () => {
    const { token } = await book();
    const res = await anyone(`/l/${token}`);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("ETag")).toBeNull();
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(embedded(html)).toEqual(await jsonOf(await anyone(`/api/l/${token}/book`)));
    expect(embedded(html).places.map((p: { id: string }) => p.id)).toEqual(["first", "wanted"]);
    expect(html).not.toContain("秘密");
    expect(html).not.toContain("secret");
    // 見ている人や招待のことは、何も入れない
    expect(html).not.toMatch(/invit|viewer|canCopy/i);
  });

  it("keeps hostile text inside the data block", async () => {
    const { token } = await book();
    const html = await (await anyone(`/l/${token}`)).text();

    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(html).not.toContain("<!--");
    expect(html).not.toMatch(/[\u2028\u2029]/);
    expect(embedded(html).places[0].name).toBe(HOSTILE);
  });

  it("preloads the first visible photos only", async () => {
    const { token } = await book();
    const html = await (await anyone(`/l/${token}`)).text();

    const preloads = [...html.matchAll(/<link rel="preload" as="image" href="([^"]+)">/g)].map((m) => m[1]);
    expect(preloads).toEqual([`/api/l/${token}/photos/photo-of-first?size=small`, `/api/l/${token}/photos/photo-of-wanted?size=small`]);
  });

  it("answers a stopped link and an unknown one with the same untouched page", async () => {
    const { listId, token } = await book();
    await send(call, "DELETE", `/api/owner/lists/${listId}/link`);
    for (const path of [`/l/${token}`, "/l/no-such-token", "/b/no-such-token", "/l/no-such-token/more"]) {
      const res = await anyone(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("Cache-Control"), path).toBe("no-store");
      expect(await res.text(), path).toBe(SHELL);
    }
  });

  it("shows a friend book the same places as its JSON route: no wants, no private ones", async () => {
    await book();
    const { token } = await jsonOf<{ token: string }>(await send(call, "POST", "/api/owner/friends", { name: "ゆき" }));
    const html = await (await anyone(`/b/${token}`)).text();

    expect(embedded(html)).toEqual(await jsonOf(await anyone(`/api/b/${token}/book`)));
    expect(embedded(html).places.map((p: { id: string }) => p.id).sort()).toEqual(["first", "secret-elsewhere", "secret-waiting"]);
    expect(html).not.toContain("秘密の行った場所");
    expect(html).not.toContain("秘密の理由");
    expect(html).not.toContain("行きたい");
  });

  it("embeds nothing when APP_ENV is not a known value", async () => {
    const { token } = await book();
    const res = await anyone(`/l/${token}`, {}, { appEnv: undefined });
    expect(await res.text()).toBe(SHELL);
  });
});
