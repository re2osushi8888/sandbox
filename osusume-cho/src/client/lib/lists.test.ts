import { expect, it } from "vitest";
import type { AnyPlace } from "./filter";
import { placesIn } from "./lists";

const place = (id: string, extra = {}) => ({ id, ...extra }) as AnyPlace;

it("keeps the list order and skips places that are gone or back in 行きたい", () => {
  const places = [place("a", { status: "went" }), place("b", { status: "went" }), place("w", { status: "want" })];
  expect(placesIn({ id: "l", name: "東京", placeIds: ["b", "gone", "w", "a"] }, places).map((p) => p.id)).toEqual(["b", "a"]);
});
