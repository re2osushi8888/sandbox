import { expect, it } from "vitest";
import { type AnyPlace, applyFilter, chipCounts, type Filter, prefCounts } from "./filter";

const place = (id: string, pref: string | null, city: string | null, area: string | null) => ({ id, name: id, note: "", pref, city, area, tags: { genre: [], scene: [] } }) as unknown as AnyPlace;
const places = [
  place("中華街", "神奈川県", "横浜市", "中華街"),
  place("赤レンガ", "神奈川県", "横浜市", "みなとみらい"),
  place("箱根神社", "神奈川県", "箱根町", "箱根"),
  place("喫茶", "東京都", "渋谷区", "渋谷"),
  place("鴨川", "京都府", "京都市", "京都"),
  place("どこか", null, null, null),
];
const find = (f: Partial<Filter>) => applyFilter(places, { q: "", pref: "", area: [], genre: [], scene: [], ...f }).map((p) => p.id);

it("narrows by prefecture and area, and treats several areas as either", () => {
  expect(find({ pref: "神奈川県" })).toEqual(["中華街", "赤レンガ", "箱根神社"]);
  expect(find({ pref: "神奈川県", area: ["箱根", "中華街"] })).toEqual(["中華街", "箱根神社"]);
  expect(find({ pref: "その他" })).toEqual(["どこか"]);
});

it("finds the whole city by name even after it is split into areas", () => {
  expect(find({ q: "横浜" })).toEqual(["中華街", "赤レンガ"]);
  expect(find({ q: "神奈川県" })).toHaveLength(3);
});

it("does not take 東京都 for 京都", () => {
  expect(find({ q: "京都" })).toEqual(["鴨川"]);
  expect(find({ q: "東京都" })).toEqual(["喫茶"]);
});

it("counts prefectures, unknown last, and areas inside the chosen one", () => {
  expect(prefCounts(places).map((p) => [p.pref, p.count])).toEqual([["神奈川県", 3], ["京都府", 1], ["東京都", 1], ["その他", 1]]);
  const areas = chipCounts(places, { q: "", pref: "神奈川県", area: ["箱根"], genre: [], scene: [] }, ["area"]);
  expect(areas.map((a) => [a.name, a.count, a.selected])).toEqual(expect.arrayContaining([["箱根", 1, true], ["中華街", 1, false]]));
  expect(areas).toHaveLength(3);
});
