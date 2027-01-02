import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { Fetcher } from "../ports/system";
import { insertKey, insertPlace, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

resetStorage();

const fetcher: Fetcher = async () => new Response(null, { status: 302, headers: { Location: "https://www.google.com/maps/place/Link+Shop/@35.61,139.71,17z/data=!3d35.6111!4d139.7111" } });
const call = makeCall(fetcher);
const anonymous = makeCall(fetcher, null);

let token = "";
beforeEach(async () => {
  token = await insertKey();
});

async function tool(name: string, args: unknown = {}, key = token) {
  const res = await send(anonymous, "POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, { Authorization: `Bearer ${key}` });
  const { result } = await jsonOf(res);
  const text = result.content[0].text as string;
  return { isError: Boolean(result.isError), text, value: result.isError ? undefined : JSON.parse(text) };
}
const addPlaces = async (places: unknown[], listId?: string) => (await tool("add_want_places", { places, listId })).value;
const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const placeCount = async () => (await rows("SELECT id FROM places")).length;

const CAFE = { name: "喫茶 青空", area: "渋谷", address: "東京都渋谷区道玄坂2丁目", lat: 35.6595, lon: 139.7005, tags: { genre: ["カフェ"] }, reason: "静か" };

describe("add_want_places", () => {
  it("adds a private want with the tags and reason, marked with the key's name", async () => {
    const { results } = await addPlaces([CAFE]);
    expect(results).toEqual([{ result: "added", id: expect.any(String), name: "喫茶 青空", status: "want", newTags: ["カフェ"] }]);
    expect(await rows("SELECT status, visibility, note, reason, source_name, area, lat, ai_name FROM places")).toEqual([
      { status: "want", visibility: "private", note: "", reason: "静か", source_name: null, area: "渋谷", lat: 35.6595, ai_name: "Claude" },
    ]);
  });

  it("adds nothing when the same call is repeated, even at the same time", async () => {
    await Promise.all([addPlaces([CAFE]), addPlaces([CAFE])]);
    const { results } = await addPlaces([CAFE, { ...CAFE, name: "喫茶青空" }]);
    expect(results.map((r: { result: string }) => r.result)).toEqual(["already", "already"]);
    expect(await placeCount()).toBe(1);
    expect(await rows("SELECT name FROM place_tags")).toHaveLength(1);
  });

  it("keeps the order given in one call, in the book and among the waiting rows", async () => {
    const names = ["ひとつめ", "ふたつめ", "みっつめ", "よっつめ", "いつつめ"];
    await insertPlace({ id: "shown", name: "前からの店" });
    const listId = (await jsonOf<{ id: string }>(await send(call, "POST", "/api/owner/lists", { name: "順番", placeIds: ["shown"] }))).id;
    await send(call, "PUT", `/api/owner/lists/${listId}/link`);
    const { results } = await addPlaces(names.map((name, i) => ({ name, lat: 35.6 + i / 100, lon: 139.7 })), listId);
    const ids = results.map((r: { id: string }) => r.id);

    const { places } = await jsonOf(await call("/api/owner/places"));
    expect(places.filter((p: { id: string }) => ids.includes(p.id)).map((p: { name: string }) => p.name)).toEqual(names);
    const { waiting } = await jsonOf<{ waiting: { placeId: string }[] }>(await call("/api/owner/ai-entries"));
    expect(waiting.map((w) => w.placeId)).toEqual(ids);
  });

  it("returns a place already in the book, even one already visited", async () => {
    await insertPlace({ id: "old", name: "喫茶青空" });
    const { results } = await addPlaces([{ name: "喫茶 青空", lat: 35.6801, lon: 139.7601 }]);
    expect(results).toEqual([{ result: "already", id: "old", name: "喫茶青空", status: "went" }]);
  });

  it("reuses existing tag spellings and reports new ones", async () => {
    await insertPlace({ id: "old", name: "古い店" });
    await env.DB.prepare("INSERT INTO place_tags (place_id, kind, name) VALUES ('old', 'genre', 'Cafe'), ('old', 'scene', 'デート')").run();
    const { results } = await addPlaces([{ name: "新しい店", tags: { genre: ["ｃａｆｅ", "パン"], scene: ["デート"] } }]);
    expect(results[0].newTags).toEqual(["パン"]);
    expect((await rows("SELECT name FROM place_tags WHERE place_id <> 'old' ORDER BY name")).map((r) => r.name)).toEqual(["Cafe", "デート", "パン"]);
  });

  it("saves approximate coordinates as no pin, and says so", async () => {
    const { results } = await addPlaces([
      { name: "A", lat: 35.6595, lon: 139.7005, approximate: true },
      { name: "B", lat: 35.66, lon: 139.7 },
      { name: "C" },
    ]);
    expect(results.map((r: { noPin?: boolean }) => r.noPin)).toEqual([true, true, true]);
    expect(await rows("SELECT lat, lon FROM places WHERE lat IS NOT NULL")).toEqual([]);
  });

  it("reads the position from a Google Maps link", async () => {
    const { results } = await addPlaces([{ name: "Link Shop", googleUrl: "https://maps.app.goo.gl/x" }]);
    expect(results[0]).not.toHaveProperty("noPin");
    expect(await rows("SELECT lat, lon, google_url FROM places")).toEqual([{ lat: 35.6111, lon: 139.7111, google_url: "https://maps.app.goo.gl/x" }]);
  });

  it("reports a bad item on its own and adds the rest", async () => {
    const { results } = await addPlaces([{ name: "" }, { name: "良い店" }, { name: "悪い", note: "x" }, { name: "座標片方", lat: 35 }]);
    expect(results.map((r: { result: string }) => r.result)).toEqual(["error", "added", "error", "error"]);
    expect(results[2]).toMatchObject({ index: 2, message: "「note」は指定できません" });
    expect(await placeCount()).toBe(1);
    expect((await tool("add_want_places", { places: Array.from({ length: 11 }, (_, i) => ({ name: `p${i}` })) })).isError).toBe(true);
  });
});

describe("list_places の絞り込み", () => {
  it("filters by words, status, area and tags, and limits the answer", async () => {
    await addPlaces([CAFE, { name: "寿司屋", area: "銀座", tags: { genre: ["寿司"] } }]);
    await insertPlace({ id: "went", name: "行った店" });
    const names = async (args: unknown) => (await tool("list_places", args)).value.places.map((p: { name: string }) => p.name).sort();
    expect(await names({ q: "静か" })).toEqual([]);
    expect(await names({ q: "道玄坂" })).toEqual(["喫茶 青空"]);
    expect(await names({ status: "went" })).toEqual(["行った店"]);
    expect(await names({ area: "銀座" })).toEqual(["寿司屋"]);
    expect(await names({ tags: ["カフェ"] })).toEqual(["喫茶 青空"]);
    const limited = (await tool("list_places", { limit: 1 })).value;
    expect(limited.total).toBe(3);
    expect(limited.places).toHaveLength(1);
    expect(limited.places[0]).not.toHaveProperty("lat");
  });
});

describe("リスト", () => {
  const newList = async (name = "ランチ") => (await tool("create_list", { name })).value.id as string;
  const share = async (listId: string) => (await jsonOf<{ token: string }>(await send(call, "PUT", `/api/owner/lists/${listId}/link`))).token;
  const seenByLink = async (link: string) => (await jsonOf(await anonymous(`/api/l/${link}/book`)));

  it("creates a list once per name, and adds to it", async () => {
    const listId = await newList();
    expect((await tool("create_list", { name: "ランチ" })).value).toEqual({ id: listId, name: "ランチ", created: false });
    const { results } = await addPlaces([CAFE], listId);
    expect(results[0].list).toBe("added");
    expect((await addPlaces([CAFE], listId)).results[0].list).toBe("already");
    expect((await tool("list_lists")).value).toEqual([{ id: listId, name: "ランチ", count: 1 }]);
  });

  it("does not let an addition reach a shared list until the owner accepts it", async () => {
    await insertPlace({ id: "shown", name: "前からの店" });
    const listId = await newList();
    await tool("add_to_list", { listId, placeIds: ["shown"] });
    const link = await share(listId);

    const { results } = await addPlaces([CAFE], listId);
    expect(results[0].list).toBe("waiting");
    const book = await seenByLink(link);
    expect(book.places.map((p: { name: string }) => p.name)).toEqual(["前からの店"]);
    expect(JSON.stringify(book)).not.toContain("青空");
    expect((await anonymous(`/api/l/${link}/photos/x`)).status).toBe(404);
    expect((await tool("list_lists")).value[0]).toMatchObject({ count: 1, shared: true, waiting: 1 });
  });

  it("waits for a place friends can see, when a friend link is open", async () => {
    await insertPlace({ id: "shown", name: "公開の店" });
    await send(call, "POST", "/api/owner/friends", { name: "ミキ" });
    const listId = await newList();
    expect((await tool("add_to_list", { listId, placeIds: ["shown"] })).value.results).toEqual([{ id: "shown", result: "waiting" }]);
  });

  it("refuses another person's list and places", async () => {
    await insertPlace({ id: "theirs", userId: "other" });
    const theirKey = await insertKey("other");
    const theirList = (await tool("create_list", { name: "他人" }, theirKey)).value.id;
    expect((await tool("add_to_list", { listId: theirList, placeIds: ["theirs"] })).isError).toBe(true);
    const listId = await newList();
    expect((await tool("add_to_list", { listId, placeIds: ["theirs", "nope"] })).value.results.map((r: { result: string }) => r.result)).toEqual(["missing", "missing"]);
    const added = await addPlaces([CAFE], theirList);
    expect(added.listError).toBeDefined();
    expect(await rows("SELECT * FROM list_places")).toEqual([]);
    expect((await tool("list_lists")).value.map((l: { name: string }) => l.name)).toEqual(["ランチ"]);
  });
});

describe("持ち主の確認と取り消し", () => {
  const mine = async () => (await jsonOf(await call("/api/owner/places"))).places as { id: string; name: string; ai?: { name: string; batch: string } }[];
  const other = makeCall(fetcher, "other");

  it("keeps the mark until the owner edits, and undoes only the unedited places of one call", async () => {
    await addPlaces([{ name: "A" }, { name: "B" }, { name: "C" }]);
    await addPlaces([{ name: "次の回" }]);
    const byName = Object.fromEntries((await mine()).map((p) => [p.name, p]));
    expect(byName.A!.ai).toEqual({ name: "Claude", batch: expect.any(String) });
    expect((await send(call, "PATCH", `/api/owner/places/${byName.A!.id}`, { note: "よかった" })).status).toBe(200);
    expect((await send(call, "POST", `/api/owner/places/${byName.B!.id}/confirm`)).status).toBe(200);

    expect(await jsonOf(await send(other, "DELETE", `/api/owner/ai-batches/${byName.C!.ai!.batch}`))).toEqual({ removed: 0 });
    expect(await jsonOf(await send(call, "DELETE", `/api/owner/ai-batches/${byName.C!.ai!.batch}`))).toEqual({ removed: 1 });
    expect((await mine()).map((p) => p.name).sort()).toEqual(["A", "B", "次の回"]);
  });

  it("puts a waiting place into the shared list only when the owner accepts it", async () => {
    const listId = (await tool("create_list", { name: "ランチ" })).value.id as string;
    const link = (await jsonOf<{ token: string }>(await send(call, "PUT", `/api/owner/lists/${listId}/link`))).token;
    await addPlaces([{ name: "認める" }, { name: "断る" }], listId);
    const { waiting } = await jsonOf(await call("/api/owner/ai-entries"));
    expect(waiting).toHaveLength(2);
    expect((await anonymous(`/api/l/${link}/book`)).status).toBe(404);

    const [yes, no] = await Promise.all(["認める", "断る"].map(async (name) => (await mine()).find((p) => p.name === name)!.id));
    expect((await send(other, "PUT", `/api/owner/lists/${listId}/proposals/${yes}`)).status).toBe(404);
    expect((await send(call, "PUT", `/api/owner/lists/${listId}/proposals/${yes}`)).status).toBe(200);
    expect((await send(call, "DELETE", `/api/owner/lists/${listId}/proposals/${no}`)).status).toBe(200);

    const book = await jsonOf(await anonymous(`/api/l/${link}/book`));
    expect(book.places.map((p: { name: string }) => p.name)).toEqual(["認める"]);
    expect(JSON.stringify(book)).not.toContain("Claude");
    expect((await jsonOf(await call("/api/owner/ai-entries"))).waiting).toEqual([]);
    expect((await mine()).find((p) => p.name === "認める")!.ai).toBeUndefined();
  });

  it("lists what the AI put into a list before the owner sends it", async () => {
    await insertPlace({ id: "old", name: "前からの店", status: "want" });
    const listId = (await tool("create_list", { name: "後で送る" })).value.id as string;
    await tool("add_to_list", { listId, placeIds: ["old"] });
    expect((await jsonOf(await call("/api/owner/ai-entries"))).added).toEqual([{ listId, placeId: "old", by: "Claude" }]);
  });
});
