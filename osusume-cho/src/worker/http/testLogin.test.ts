import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { insertPlace, jsonOf, makeCall, resetStorage } from "../testing/helpers";

resetStorage();
const anon = makeCall(undefined, null);
const OPEN = { vars: { TEST_LOGIN: "1" } };
const tap = (user: number, options: Parameters<typeof anon>[2] = OPEN) => anon("/api/auth/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user }) }, options);
const cookieFrom = (res: Response) => res.headers.getSetCookie()[0]!.split(";")[0]!;
const as = async (cookie: string, path: string) => jsonOf(await anon(path, { headers: { Cookie: cookie } }));
const everything = async () => {
  const rows = [];
  for (const table of ["users", "places", "place_tags", "photos", "lists", "list_places", "friends", "received_links", "passwords"]) {
    rows.push((await env.DB.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()).results);
  }
  return rows;
};

describe("テスト用のログイン", () => {
  it("is closed unless the local flag is set", async () => {
    for (const vars of [{}, { TEST_LOGIN: "" }, { TEST_LOGIN: "0" }, { TEST_LOGIN: "true" }]) {
      expect((await tap(1, { vars })).status).toBe(404);
      expect(await jsonOf(await anon("/api/auth", {}, { vars }))).not.toHaveProperty("testLogin");
    }
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE id LIKE 'test-%'").first<{ n: number }>())!.n).toBe(0);
  });

  it("stays closed in production even with the flag", async () => {
    const options = { appEnv: "production", ...OPEN };
    expect((await tap(1, options)).status).toBe(404);
    expect(await jsonOf(await anon("/api/auth", {}, options))).not.toHaveProperty("testLogin");
  });

  it("logs in with one request; the three users have places, a list, and each other's books", async () => {
    expect(await jsonOf(await anon("/api/auth", {}, OPEN))).toMatchObject({ testLogin: true });
    const res = await tap(1);
    expect(res.status).toBe(200);
    const cookie = cookieFrom(res);
    expect((await as(cookie, "/api/owner/me")).name).toBe("ユーザー1");
    const { places } = await as(cookie, "/api/owner/places");
    expect(places.map((p: { status: string }) => p.status).sort()).toEqual(["want", "went", "went", "went"]);
    expect((await as(cookie, "/api/owner/lists")).lists).toHaveLength(1);
    const { books } = await as(cookie, "/api/owner/received");
    expect(books.map((b: { name: string; places: number; added: number }) => [b.name, b.places, b.added]).sort()).toEqual([["ユーザー2", 3, 1], ["ユーザー3", 3, 1]]);
    const withPhoto = places.find((p: { photoIds: string[] }) => p.photoIds.length > 0);
    expect((await anon(`/api/owner/photos/${withPhoto.photoIds[0]}`, { headers: { Cookie: cookie } })).status).toBe(200);
  });

  it("does not add or restore anything on a second tap", async () => {
    await tap(1);
    await env.DB.prepare("DELETE FROM places WHERE id = 'test-1-1'").run();
    const before = await everything();
    expect((await tap(1)).status).toBe(200);
    expect((await tap(2)).status).toBe(200);
    expect(await everything()).toEqual(before);
  });

  it("recreates a deleted test user with the links in both directions", async () => {
    await tap(1);
    await env.DB.prepare("DELETE FROM users WHERE id = 'test-user-2'").run();
    const cookie = cookieFrom(await tap(2));
    expect((await as(cookie, "/api/owner/received")).books).toHaveLength(2);
    expect((await as(cookieFrom(await tap(1)), "/api/owner/received")).books).toHaveLength(2);
  });

  it("leaves unclaimed and other people's data alone, and the first real sign-up still gets the local book", async () => {
    await insertPlace({ id: "real", name: "本物", userId: "owner" });
    await insertPlace({ id: "theirs", name: "ほかの人", userId: "other" });
    const mine = async () => (await env.DB.prepare("SELECT * FROM places WHERE user_id IN ('owner', 'other') ORDER BY id").all()).results;
    const before = await mine();

    const test = cookieFrom(await tap(1));
    expect(await mine()).toEqual(before);
    expect(JSON.stringify(await as(test, "/api/owner/places"))).not.toContain("本物");
    expect(await jsonOf(await anon("/api/auth", {}, OPEN))).toMatchObject({ claims: true });

    const signed = await anon("/api/auth/password/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: "realowner", password: "password-1234" }) }, OPEN);
    expect((await as(cookieFrom(signed), "/api/owner/places")).places.map((p: { name: string }) => p.name)).toEqual(["本物"]);
  });

  it("refuses a user number that does not exist", async () => {
    expect((await tap(4)).status).toBe(400);
  });
});
