import { describe, expect, it } from "vitest";
import type { OwnerPlace } from "../../shared/types";
import { planSend, visibleToFriends } from "./sendFilter";

const place = (id: string, over: Partial<OwnerPlace>): OwnerPlace =>
  ({
    id,
    name: id,
    note: "",
    lat: null,
    lon: null,
    area: null,
    pref: null,
    city: null,
    visitedMonth: null,
    tags: { genre: [], scene: [] },
    photoIds: [],
    mapsUrl: "https://www.google.com/maps",
    status: "went",
    visibility: "friends",
    address: null,
    reason: "",
    sourceName: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...over,
  }) as OwnerPlace;

const places = [
  place("公開カフェ", { tags: { genre: ["カフェ"], scene: ["デート"] }, note: "窓際の席" }),
  place("公開公園", { tags: { genre: ["公園"], scene: [] } }),
  place("自分だけの秘密の店", { visibility: "private", tags: { genre: ["秘密基地"], scene: ["ひとりで"] }, note: "裏口から入る" }),
];

describe("planSend", () => {
  it("友達に見える場所だけを数える", () => {
    expect(visibleToFriends(places).map((p) => p.id)).toEqual(["公開カフェ", "公開公園"]);
    const plan = planSend(places, { q: "", pref: "", area: [], genre: ["カフェ"], scene: [] });
    expect(plan).toMatchObject({ count: 1, droppedTags: [], droppedText: null });
  });

  it("自分だけの場所にしかないタグは、リンクに載せない", () => {
    const plan = planSend(places, { q: "", pref: "", area: [], genre: ["カフェ", "秘密基地"], scene: ["ひとりで"] });
    expect(plan.filter).toEqual({ q: "", pref: "", area: [], genre: ["カフェ"], scene: [] });
    expect(plan.droppedTags).toEqual(["秘密基地", "ひとりで"]);
    expect(plan.count).toBe(0); // 「ひとりで」は友達に見える場所に無いので、元の条件には 1 つも合わない
  });

  it("自分だけの場所にしか合わない検索語は、リンクに載せない。友達に見える場所は 0 と数える", () => {
    const plan = planSend(places, { q: "裏口", pref: "", area: [], genre: [], scene: [] });
    expect(plan.filter.q).toBe("");
    expect(plan.droppedText).toBe("裏口");
    expect(plan.count).toBe(0);
  });

  it("友達に見える場所に合う検索語は残す", () => {
    const plan = planSend(places, { q: "窓際", pref: "", area: [], genre: [], scene: [] });
    expect(plan).toMatchObject({ filter: { q: "窓際" }, count: 1, droppedText: null });
  });

  it("同じ種類のタグは、外しても結果が変わらない（どれかに合えばよい）", () => {
    const plan = planSend(places, { q: "", pref: "", area: [], genre: ["公園", "秘密基地"], scene: [] });
    expect(plan).toMatchObject({ filter: { genre: ["公園"] }, count: 1, droppedTags: ["秘密基地"] });
  });

  it("元の条件に合う場所が友達に見えないなら、条件を外して広げた数ではなく 0 と数える", () => {
    expect(planSend(places, { q: "", pref: "", area: [], genre: ["公園"], scene: ["ひとりで"] }).count).toBe(0);
    expect(planSend(places, { q: "", pref: "", area: [], genre: ["秘密基地"], scene: [] }).count).toBe(0);
    expect(planSend(places, { q: "公園", pref: "", area: [], genre: ["カフェ"], scene: [] }).count).toBe(0);
  });

  it("友達に見える場所が 1 つも無ければ 0", () => {
    expect(planSend([places[2]!], { q: "", pref: "", area: [], genre: ["秘密基地"], scene: [] })).toMatchObject({ count: 0, droppedTags: ["秘密基地"] });
    expect(planSend([places[2]!], { q: "", pref: "", area: [], genre: [], scene: [] }).count).toBe(0);
  });

  it("自分だけの場所にしかない県とエリアは、リンクに載せない", () => {
    const some = [place("公開", { pref: "神奈川県", area: "横浜" }), place("秘密", { visibility: "private", pref: "神奈川県", area: "箱根" }), place("秘密2", { visibility: "private", pref: "静岡県" })];
    const none = { q: "", area: [], genre: [], scene: [] };
    expect(planSend(some, { ...none, pref: "神奈川県", area: ["横浜", "箱根"] })).toMatchObject({ filter: { pref: "神奈川県", area: ["横浜"] }, count: 1, droppedTags: ["箱根"] });
    expect(planSend(some, { ...none, pref: "静岡県" })).toMatchObject({ filter: { pref: "" }, count: 0, droppedTags: ["静岡"] });
  });

  it("行きたい場所は友達に見えない", () => {
    const want = place("行きたい", { status: "want", visibility: "private", tags: { genre: ["寿司"], scene: [] } });
    expect(planSend([want], { q: "", pref: "", area: [], genre: ["寿司"], scene: [] }).count).toBe(0);
  });
});
