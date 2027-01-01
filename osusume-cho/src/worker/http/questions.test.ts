import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { Fetcher } from "../ports/system";
import { jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

resetStorage();

const NOMINATIM_RESULT = [{ lat: "35.6586", lon: "139.7454", name: "東京タワー", address: { suburb: "芝公園", city: "港区" } }];
const fetcher: Fetcher = async () => Response.json(NOMINATIM_RESULT);
const call = makeCall(fetcher);

async function ask(body = "渋谷でランチ、おすすめ教えて") {
  return jsonOf<{ id: string; token: string; expiresAt: string; createdAt: string }>(
    await send(call, "POST", "/api/owner/questions", { body }),
  );
}

const answer = (token: string, extra: Record<string, unknown> = {}) =>
  send(call, "POST", `/api/q/${token}/answers`, { friendName: "ミキ", comment: "ここのカレーが最高", name: "カレー屋", place: null, ...extra });

const places = async () => (await jsonOf(await call("/api/owner/places"))).places;

describe("質問と教えてリンク", () => {
  it("creates a question that expires in 14 days with a 128-bit token", async () => {
    const res = await send(call, "POST", "/api/owner/questions", { body: "おすすめは？" });
    expect(res.status).toBe(201);
    const q = await jsonOf(res);
    expect(q).toMatchObject({ body: "おすすめは？", closedAt: null, answerCount: 0 });
    expect(q.token.length * 6).toBeGreaterThanOrEqual(128);
    const days = (Date.parse(q.expiresAt) - Date.parse(q.createdAt)) / 86_400_000;
    expect(days).toBeCloseTo(14, 5);
    expect((await jsonOf(await call("/api/owner/questions"))).questions).toEqual([q]);
  });

  it("validates the question text and rejects unknown fields", async () => {
    for (const body of [{ body: "" }, { body: "あ".repeat(201) }, { body: "x", expiresAt: "2099-01-01" }, {}]) {
      expect((await send(call, "POST", "/api/owner/questions", body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await send(call, "POST", "/api/owner/questions", { body: "あ".repeat(200) })).status).toBe(201);
  });

  it("shows friends only the question text", async () => {
    const q = await ask();
    const res = await call(`/api/q/${q.token}`);
    expect(await res.json()).toEqual({ body: "渋谷でランチ、おすすめ教えて", ownerName: "" });
  });

  it("closes a question, and the close time stays when closed twice", async () => {
    const q = await ask();
    const first = await jsonOf(await send(call, "PATCH", `/api/owner/questions/${q.id}`, { action: "close" }));
    const second = await jsonOf(await send(call, "PATCH", `/api/owner/questions/${q.id}`, { action: "close" }));
    expect(first.closedAt).toEqual(expect.any(String));
    expect(second.closedAt).toBe(first.closedAt);
    expect((await send(call, "PATCH", `/api/owner/questions/${q.id}`, { action: "open" })).status).toBe(400);
    expect((await send(call, "PATCH", "/api/owner/questions/nope", { action: "close" })).status).toBe(404);
  });

  it("answers closed, expired, full and unknown tokens with the same 404", async () => {
    const closed = await ask();
    await send(call, "PATCH", `/api/owner/questions/${closed.id}`, { action: "close" });
    const expired = await ask();
    await env.DB.prepare("UPDATE questions SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").bind(expired.id).run();
    const full = await ask();
    for (let i = 0; i < 20; i++) expect((await answer(full.token, { name: `店${i}` })).status).toBe(201);

    const reference = await call("/api/q/unknown-token");
    expect(reference.status).toBe(404);
    const referenceBody = await reference.text();
    for (const token of [closed.token, expired.token, full.token]) {
      for (const [method, suffix] of [["GET", ""], ["GET", "/search?q=渋谷"], ["POST", "/answers"]] as const) {
        const res = method === "GET" ? await call(`/api/q/${token}${suffix}`) : await answer(token);
        // 回答がいっぱいのときの POST だけ、別の 409 を返してよい
        if (token === full.token && suffix === "/answers") {
          expect(res.status).toBe(409);
          continue;
        }
        expect(res.status, `${token} ${suffix}`).toBe(404);
        expect(await res.text()).toBe(referenceBody);
        expect([...res.headers].sort()).toEqual([...reference.headers].sort());
      }
    }
  });
});

describe("回答", () => {
  it("saves an answer as a private want with reason, source name and question; the response says only ok", async () => {
    const q = await ask();
    const res = await answer(q.token, {
      place: { name: "東京タワー", lat: 35.6586, lon: 139.7454, area: "芝公園", address: "東京都港区芝公園", googleUrl: "https://maps.app.goo.gl/abc" },
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });

    const [place] = await places();
    expect(place).toMatchObject({
      status: "want",
      visibility: "private",
      name: "カレー屋",
      note: "",
      reason: "ここのカレーが最高",
      sourceName: "ミキ",
      lat: 35.6586,
      lon: 139.7454,
      area: "芝公園",
      address: "東京都港区芝公園",
      mapsUrl: "https://maps.app.goo.gl/abc",
    });
    expect((await env.DB.prepare("SELECT question_id FROM places").first<{ question_id: string }>())!.question_id).toBe(q.id);
    expect((await jsonOf(await call("/api/owner/questions"))).questions[0].answerCount).toBe(1);
    expect(await (await call("/api/book")).text()).not.toContain("カレー屋");
  });

  it("accepts an answer with no place at all", async () => {
    const q = await ask();
    expect((await answer(q.token)).status).toBe(201);
    expect((await places())[0]).toMatchObject({ lat: null, lon: null });
  });

  it("never lets the friend choose visibility, status or the note", async () => {
    const q = await ask();
    for (const extra of [{ visibility: "friends" }, { status: "went" }, { note: "x" }, { questionId: "other" }]) {
      expect((await answer(q.token, extra)).status).toBe(400);
    }
    expect(await places()).toEqual([]);
  });

  it.each([
    ["empty friend name", { friendName: " " }],
    ["long friend name", { friendName: "あ".repeat(41) }],
    ["long comment", { comment: "あ".repeat(2001) }],
    ["empty name", { name: "" }],
    ["long name", { name: "あ".repeat(101) }],
    ["bad lat", { place: { name: "x", lat: 100, lon: 0 } }],
    ["missing coordinates", { place: { name: "x" } }],
    ["http link", { place: { name: "x", lat: 1, lon: 1, googleUrl: "http://maps.google.com/" } }],
    ["foreign link", { place: { name: "x", lat: 1, lon: 1, googleUrl: "https://example.com/" } }],
    ["unknown place field", { place: { name: "x", lat: 1, lon: 1, visibility: "friends" } }],
  ])("rejects %s", async (_label, extra) => {
    const q = await ask();
    const res = await answer(q.token, extra);
    expect(res.status).toBe(400);
    expect((await jsonOf(res)).error).toEqual(expect.any(String));
    expect(await places()).toEqual([]);
  });

  it("keeps to 20 answers per question when 30 arrive at once", async () => {
    const q = await ask();
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => answer(q.token, { name: `店${i}` })));
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(20);
    expect(statuses.filter((s) => s === 409)).toHaveLength(10);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM places WHERE question_id = ?").bind(q.id).first<{ n: number }>())!.n).toBe(20);
  });

  it("keeps a want after its question is gone, and after it becomes went the reason stays hidden", async () => {
    const q = await ask();
    await answer(q.token, { comment: "絶対に内緒の理由" });
    await env.DB.prepare("DELETE FROM questions WHERE id = ?").bind(q.id).run();
    const [place] = await places();
    expect(place.reason).toBe("絶対に内緒の理由");

    await send(call, "PATCH", `/api/owner/places/${place.id}`, { status: "went" });
    await send(call, "PATCH", `/api/owner/places/${place.id}`, { visibility: "friends" });
    const text = await (await call("/api/book")).text();
    expect(text).toContain("カレー屋");
    for (const secret of ["絶対に内緒の理由", "ミキ"]) expect(text).not.toContain(secret);
  });
});

describe("回答用の検索", () => {
  it("searches through the shared search module", async () => {
    const q = await ask();
    const res = await call(`/api/q/${q.token}/search?q=${encodeURIComponent("東京タワー")}`);
    expect(res.status).toBe(200);
    expect((await jsonOf(res)).candidates[0]).toMatchObject({ name: "東京タワー", lat: 35.6586, area: "芝公園" });
  });

  it("allows 60 searches per question, counted in D1, even when they arrive at once", async () => {
    const q = await ask();
    const other = await ask();
    const results = await Promise.all(
      Array.from({ length: 70 }, (_, i) => call(`/api/q/${q.token}/search?q=${encodeURIComponent(`店${i}`)}`)),
    );
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(60);
    expect(statuses.filter((s) => s === 429)).toHaveLength(10);
    expect((await jsonOf(results[statuses.indexOf(429)]!)).error).toEqual(expect.any(String));
    // 別の質問の枠は減らない
    expect((await call(`/api/q/${other.token}/search?q=a`)).status).toBe(200);
  });
});
