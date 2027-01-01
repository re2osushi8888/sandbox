import type { FriendLink, OwnerPlace } from "../../shared/types";
import { fold } from "../lib/filter";

/** 「教えてくれた人」の候補。よく教えてくれる人から順に、そのあとに友達リンクの名前 */
export function knownPeople(places: OwnerPlace[], friends: FriendLink[]): string[] {
  const counts = new Map<string, number>();
  for (const { sourceName } of places) if (sourceName) counts.set(sourceName, (counts.get(sourceName) ?? 0) + 1);
  const named = [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  return [...new Set([...named, ...friends.map((f) => f.name)])];
}

/** 打った文字で絞る。選び終わっているとき（ちょうど同じ名前）は、選び直せるように全員を返す */
export function matchPeople(people: string[], text: string): string[] {
  const q = fold(text.trim());
  return people.includes(text.trim()) ? people : people.filter((name) => fold(name).includes(q));
}
