import { expect, it } from "vitest";
import type { FriendLink, OwnerPlace } from "../../shared/types";
import { knownPeople, matchPeople } from "./people";

const from = (sourceName: string | null) => ({ sourceName }) as OwnerPlace;
const friend = (name: string) => ({ name }) as FriendLink;

it("よく教えてくれる人から並べ、友達リンクの名前を重複なく足す", () => {
  expect(knownPeople([from("ケン"), from("さくら"), from(null), from("さくら")], [friend("ケン"), friend("Mai")])).toEqual(["さくら", "ケン", "Mai"]);
});

it("かな・大文字小文字の違いを無視して絞り、選び終わったら全員を返す", () => {
  const people = ["さくら", "ケン", "Mai"];
  expect(matchPeople(people, "")).toEqual(people);
  expect(matchPeople(people, "けん")).toEqual(["ケン"]);
  expect(matchPeople(people, "m")).toEqual(["Mai"]);
  expect(matchPeople(people, "知らない人")).toEqual([]);
  expect(matchPeople(people, "ケン")).toEqual(people);
});
