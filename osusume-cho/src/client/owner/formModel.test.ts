import { describe, expect, it } from "vitest";
import type { OwnerPlace } from "../../shared/types";
import { adoptedPatch, blankForm, buildPatch, loadedForm, mergeForm, startForm } from "./formModel";

const place = (over: Partial<OwnerPlace> = {}): OwnerPlace =>
  ({
    id: "p1",
    name: "喫茶 ひだまり",
    note: "窓際が落ち着く",
    lat: 35.1,
    lon: 139.1,
    area: "谷中",
    visitedMonth: "2026-08",
    tags: { genre: ["カフェ"], scene: ["ひとりで"] },
    photoIds: [],
    mapsUrl: "https://www.google.com/maps",
    status: "went",
    visibility: "friends",
    address: null,
    reason: "",
    sourceName: null,
    createdAt: "2026-08-01T00:00:00.000Z",
    ...over,
  }) as OwnerPlace;

describe("buildPatch", () => {
  it("何も変えていなければ何も送らない", () => {
    const loaded = loadedForm(place());
    expect(buildPatch(loaded, { ...loaded })).toEqual({});
  });

  it("変えた項目だけ送る", () => {
    const loaded = loadedForm(place());
    expect(buildPatch(loaded, { ...loaded, note: "  夜がいい  " })).toEqual({ note: "夜がいい" });
    expect(buildPatch(loaded, { ...loaded, area: " 根津 " })).toEqual({ area: "根津" });
    expect(buildPatch(loaded, { ...loaded, area: "" })).toEqual({ area: null });
    expect(buildPatch(loaded, { ...loaded, genre: ["カフェ", "パン"] })).toEqual({ tags: { genre: ["カフェ", "パン"] } });
  });

  it("タグは順番が違うだけなら変えていない扱い", () => {
    const loaded = loadedForm(place({ tags: { genre: ["カフェ", "パン"], scene: [] } }));
    expect(buildPatch(loaded, { ...loaded, genre: ["パン", "カフェ"] })).toEqual({});
  });

  it("月が無い「行った」は、触らなければ月を送らず、空のままなら null", () => {
    const loaded = loadedForm(place({ visitedMonth: null }));
    expect(loaded.visitedMonth).toBe("");
    expect(buildPatch(loaded, { ...loaded, note: "よかった" })).toEqual({ note: "よかった" });
    const dated = loadedForm(place());
    expect(buildPatch(dated, { ...dated, visitedMonth: "" })).toEqual({ visitedMonth: null });
  });

  it("「行きたい」→「行った」にするときは、画面に出ている一言と月を一緒に送る", () => {
    const want = place({ status: "want", visibility: "private", note: "", visitedMonth: null, reason: "友達が言っていた", sourceName: "友達B" });
    const mode = { kind: "went", place: want } as const;
    const form = startForm(mode, new Date(2027, 0, 5));
    expect(form).toMatchObject({ status: "went", note: "", visitedMonth: "2027-01", visibility: "private", reason: "友達が言っていた" });
    expect(buildPatch(loadedForm(want), { ...form, note: "おいしかった" })).toEqual({ status: "went", note: "おいしかった", visitedMonth: "2027-01" });
  });

  it("「行った」は reason / sourceName を送らない", () => {
    const loaded = loadedForm(place({ reason: "前の理由" }));
    expect(buildPatch(loaded, { ...loaded, reason: "書き換えた" })).toEqual({});
  });
});

describe("startForm / blankForm", () => {
  it("月が無い「行った」の編集は、月を空のまま開く", () => {
    expect(startForm({ kind: "edit", place: place({ visitedMonth: null }) }).visitedMonth).toBe("");
  });

  it("既定の月は開いた時点の月（読み込み時に固定しない）", () => {
    expect(blankForm(new Date(2026, 11, 31)).visitedMonth).toBe("2026-12");
    expect(blankForm(new Date(2027, 0, 1)).visitedMonth).toBe("2027-01");
  });
});

describe("mergeForm", () => {
  const savedLoaded = loadedForm(place({ note: "古い一言", tags: { genre: ["カフェ"], scene: [] } }));
  const current = loadedForm(place({ note: "新しい一言", name: "喫茶 ひだまり 本店", tags: { genre: ["カフェ", "喫茶店"], scene: ["ひとりで"] } }));

  it("触っていない項目は、下書きより新しいサーバーの値を使う（戻さない）", () => {
    const saved = { ...savedLoaded, genre: ["カフェ", "パン"] };
    const { form, conflicts } = mergeForm(savedLoaded, saved, current);
    expect(form.name).toBe("喫茶 ひだまり 本店");
    expect(form.note).toBe("新しい一言");
    expect(conflicts).toEqual([]);
  });

  it("タグは足した分・外した分だけを、いまのタグに重ねる", () => {
    const saved = { ...savedLoaded, genre: ["パン"] };
    const { form } = mergeForm(savedLoaded, saved, current);
    expect(form.genre).toEqual(["喫茶店", "パン"]);
    expect(form.scene).toEqual(["ひとりで"]);
  });

  it("入力した項目は残し、ほかでも変わっていたときは知らせる", () => {
    const saved = { ...savedLoaded, note: "自分で書き直した" };
    const { form, conflicts } = mergeForm(savedLoaded, saved, current);
    expect(form.note).toBe("自分で書き直した");
    expect(conflicts).toEqual(["一言"]);
  });

  it("サーバーが変わっていなければ、入力はそのまま残り、知らせない", () => {
    const saved = { ...savedLoaded, note: "自分で書き直した" };
    const { form, conflicts } = mergeForm(savedLoaded, saved, savedLoaded);
    expect(form).toEqual(saved);
    expect(conflicts).toEqual([]);
  });
});

describe("adoptedPatch（作れたか分からなかった場所を使う）", () => {
  const spot = { lat: 35.1, lon: 139.1, address: null, googleUrl: null };

  it("同じ内容なら何も送らない", () => {
    const saved = place({ visibility: "private" });
    expect(adoptedPatch(saved, { ...loadedForm(saved), visibility: "friends" }, spot)).toEqual({});
  });

  it("押し直すまでに直した文章と位置は送る。公開範囲は、写真のあとで切り替えるので送らない", () => {
    const saved = place({ visibility: "private" });
    const form = { ...loadedForm(saved), name: "直した名前", note: "直した一言", visibility: "friends" as const };
    expect(adoptedPatch(saved, form, { ...spot, lat: 36, address: "東京都" })).toEqual({ name: "直した名前", note: "直した一言", lat: 36, lon: 139.1, address: "東京都" });
  });
});
