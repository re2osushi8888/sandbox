import { describe, expect, it } from "vitest";
import type { PlaceList } from "../../shared/types";
import { insertPlace, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

resetStorage();
const call = makeCall();
const O = "/api/owner";

const create = async (name: string, placeIds: string[] = []) => jsonOf(await send(call, "POST", `${O}/lists`, { name, placeIds }));
const lists = async () => (await jsonOf(await call(`${O}/lists`))).lists;
const friendBook = async () => {
  const { token } = await jsonOf(await send(call, "POST", `${O}/friends`, { name: "友達" }));
  return (await call(`/api/b/${token}/book`)).text();
};

describe("リスト", () => {
  it("keeps the given order, and drops duplicates and unknown places; 行った and 行きたい mix", async () => {
    await insertPlace({ id: "a" });
    await insertPlace({ id: "b" });
    await insertPlace({ id: "w", status: "want" });

    const list = await create(" 東京のお店 ", ["b", "w", "a", "b", "nope"]);

    expect(list).toEqual({ id: expect.any(String), name: "東京のお店", placeIds: ["b", "w", "a"] });
    expect(await lists()).toEqual([list]);
  });

  it("reorders and renames independently", async () => {
    await insertPlace({ id: "a" });
    await insertPlace({ id: "b" });
    const { id } = await create("前の名前", ["a", "b"]);

    expect(await jsonOf(await send(call, "PATCH", `${O}/lists/${id}`, { placeIds: ["b", "a"] }))).toMatchObject({ name: "前の名前", placeIds: ["b", "a"] });
    expect(await jsonOf(await send(call, "PATCH", `${O}/lists/${id}`, { name: "次の名前" }))).toMatchObject({ name: "次の名前", placeIds: ["b", "a"] });
  });

  it("rejects bad input and unknown lists", async () => {
    await insertPlace({ id: "a" });
    await insertPlace({ id: "w", status: "want" });
    const { id } = await create("東京");
    const status = async (method: string, path: string, body?: unknown) => (await send(call, method, O + path, body)).status;

    expect(await status("POST", "/lists", { name: "  " })).toBe(400);
    expect(await status("POST", "/lists", {})).toBe(400);
    expect(await status("POST", "/lists", { name: "あ".repeat(41) })).toBe(400);
    expect(await status("POST", "/lists", { name: "東京", placeIds: [1] })).toBe(400);
    expect(await status("PATCH", `/lists/${id}`, {})).toBe(400);
    expect(await status("PATCH", "/lists/nope", { name: "東京" })).toBe(404);
    expect(await status("DELETE", "/lists/nope")).toBe(404);
    expect(await status("PUT", "/places/nope/lists", { listIds: [id] })).toBe(404);
    expect(await status("PUT", "/places/w/lists", { listIds: [id] })).toBe(200);
    expect(await status("PUT", "/places/a/lists", {})).toBe(400);
  });

  it("deletes only the list, and a deleted place leaves its lists", async () => {
    await insertPlace({ id: "a" });
    await insertPlace({ id: "b" });
    const one = await create("1つ目", ["a", "b"]);
    await create("2つ目", ["a", "b"]);

    await send(call, "DELETE", `${O}/lists/${one.id}`);
    await send(call, "DELETE", `${O}/places/a`);

    expect((await lists()).map((l: PlaceList) => [l.name, l.placeIds])).toEqual([["2つ目", ["b"]]]);
    expect((await jsonOf(await call(`${O}/places`))).places.map((p: { id: string }) => p.id)).toEqual(["b"]);
  });

  it("puts a place at the end of newly chosen lists and keeps its place in the others", async () => {
    for (const id of ["a", "b", "c"]) await insertPlace({ id });
    const keep = await create("そのまま", ["a", "b"]);
    const leave = await create("外す", ["a", "b"]);
    const join = await create("入れる", ["b", "c"]);

    const res = await jsonOf(await send(call, "PUT", `${O}/places/a/lists`, { listIds: [keep.id, join.id, "nope"] }));

    const after = Object.fromEntries(res.lists.map((l: PlaceList) => [l.id, l.placeIds]));
    expect(after).toEqual({ [keep.id]: ["a", "b"], [leave.id]: ["b"], [join.id]: ["b", "c", "a"] });
  });

  it("keeps a place and its number through 行きたい ⇔ 行った", async () => {
    await insertPlace({ id: "a" });
    await insertPlace({ id: "b" });
    const { id } = await create("東京", ["a", "b"]);
    for (const status of ["want", "went"]) {
      await send(call, "PATCH", `${O}/places/a`, { status });
      expect(await lists(), status).toEqual([{ id, name: "東京", placeIds: ["a", "b"] }]);
    }
  });
});

describe("友達に見えるリスト", () => {
  it("never shows a listed 行きたい place in the friend book", async () => {
    await insertPlace({ id: "open" });
    await insertPlace({ id: "hidden-want", status: "want" });
    const mixed = await create("混ぜたリスト", ["hidden-want", "open"]);
    await create("行きたいだけ", ["hidden-want"]);

    const text = await friendBook();

    expect(JSON.parse(text).lists).toEqual([{ id: mixed.id, name: "混ぜたリスト", placeIds: ["open"] }]);
    for (const hidden of ["hidden-want", "行きたいだけ"]) expect(text).not.toContain(hidden);
  });

  it("shows only visible places, and never mentions lists without one", async () => {
    await insertPlace({ id: "secret-1", visibility: "private" });
    await insertPlace({ id: "open" });
    await insertPlace({ id: "secret-2", visibility: "private" });
    const shown = await create("見えるリスト", ["secret-1", "open", "secret-2"]);
    await create("秘密のリスト", ["secret-1"]);
    await create("空のリスト");

    const text = await friendBook();

    expect(JSON.parse(text).lists).toEqual([{ id: shown.id, name: "見えるリスト", placeIds: ["open"] }]);
    for (const hidden of ["secret", "秘密", "空の"]) expect(text).not.toContain(hidden);
  });

  it("hides the list again once its last visible place is unpublished", async () => {
    await insertPlace({ id: "a" });
    await create("東京", ["a"]);
    expect(JSON.parse(await friendBook()).lists).toHaveLength(1);
    await send(call, "PATCH", `${O}/places/a`, { visibility: "private" });
    expect(JSON.parse(await friendBook()).lists).toEqual([]);
  });
});
