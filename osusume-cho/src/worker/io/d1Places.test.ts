import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { PlaceId, UserId } from "../domain/ids";
import type { PlaceName, Tag } from "../domain/place";
import { insertPlace, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";
import { d1Places } from "./d1Places";

resetStorage();
const call = makeCall();
const OWNER = UserId("owner");
const ID = PlaceId("p");

it("writes nothing at all when the state is no longer the one that was read", async () => {
  await insertPlace({ id: "p", visibility: "friends" });
  await env.DB.batch([
    env.DB.prepare("INSERT INTO lists (id, name, created_at, user_id) VALUES ('l', 'l', '2026-01-01T00:00:00.000Z', 'owner')"),
    env.DB.prepare("INSERT INTO list_places (list_id, place_id, position) VALUES ('l', 'p', 0)"),
  ]);
  const places = d1Places(env.DB);
  const read = (await places.find(OWNER, ID))!;
  const want = { ...read, status: "want", visibility: "private" } as const;
  await env.DB.prepare("UPDATE places SET visibility = 'private' WHERE id = 'p' AND user_id = 'owner'").run();
  const inList = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM list_places").first<{ n: number }>())!.n;
  const change = { details: { tags: { genre: ["カフェ" as never] } }, move: { from: read, to: want } };

  expect(await places.update(OWNER, ID, change)).toBe("stale");
  expect(await places.find(OWNER, ID)).toMatchObject({ status: "went", visibility: "private", tags: { genre: [] } });
  expect(await inList()).toBe(1);

  const fresh = (await places.find(OWNER, ID))!;
  expect(await places.update(OWNER, ID, { ...change, move: { from: fresh, to: want } })).toBe("saved");
  expect(await places.find(OWNER, ID)).toMatchObject({ status: "want", tags: { genre: ["カフェ"] } });
  // 「行きたい」に戻しても、リストには残る
  expect(await inList()).toBe(1);
});

it("rolls the tag rewrite back when the update of the place fails", async () => {
  await insertPlace({ id: "p" });
  await env.DB.prepare("INSERT INTO place_tags (place_id, kind, name) VALUES ('p', 'genre', 'カフェ')").run();
  const places = d1Places(env.DB);

  // 店名は NOT NULL なので、最後の UPDATE だけが失敗する
  await expect(places.update(OWNER, ID, { details: { name: null as never, tags: { genre: ["喫茶" as never] } }, move: null })).rejects.toThrow();
  expect(await places.find(OWNER, ID)).toMatchObject({ name: "p", tags: { genre: ["カフェ"] } });
});

it("applies the place update and the tag rewrite in one batch (a failing tag insert rolls the update back)", async () => {
  const { id } = await jsonOf(await send(call, "POST", "/api/owner/places", { status: "went", name: "元", lat: 35.68, lon: 139.76, tags: { genre: ["カフェ"], scene: [] } }));
  // place_tags の主キー (place_id, kind, name) に合わせて、同じ名前が2つ入ると途中で失敗する形にする
  const same = ["同じ", "同じ"] as unknown as readonly Tag[];
  await expect(
    d1Places(env.DB).update(UserId("owner"), PlaceId(id), { details: { name: "途中まで" as PlaceName, tags: { genre: same } }, move: null }),
  ).rejects.toThrow();
  const { places } = await jsonOf(await call("/api/owner/places"));
  expect(places.find((p: { id: string }) => p.id === id)).toMatchObject({ name: "元", tags: { genre: ["カフェ"], scene: [] } });
});
