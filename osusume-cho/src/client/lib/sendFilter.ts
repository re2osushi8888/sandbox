import { applyFilter, type AnyPlace, type Filter, isOwnerPlace, prefLabel, prefOf } from "./filter";

// 「この条件で送る」。友達に見える場所だけで条件を作り直す（自分だけの場所のタグや言葉を、リンクに載せない）

/** 友達が見られる場所だけ（行った、かつ友達みんな） */
export const visibleToFriends = (places: AnyPlace[]): AnyPlace[] => places.filter((p) => !isOwnerPlace(p) || (p.status === "went" && p.visibility === "friends"));

/** リストのリンク（/l/:token）で見える場所。友達の帳面と違って、「行きたい」も見える */
export const visibleInListLink = (places: AnyPlace[]): AnyPlace[] => places.filter((p) => !isOwnerPlace(p) || p.status === "want" || p.visibility === "friends");

export interface SendPlan {
  /** リンクに付ける条件（友達に見える場所に無いタグ・言葉は外してある） */
  filter: Filter;
  /** 元の条件に合う、友達に見える場所の数。0 のときはリンクを作らない（条件を外した広いリンクを送らない） */
  count: number;
  /** 友達に見える場所に無いので外した県・エリア・タグ */
  droppedTags: string[];
  /** 友達に見える場所に合うものが無いので外した検索語 */
  droppedText: string | null;
}

export function planSend(places: AnyPlace[], filter: Filter): SendPlan {
  const visible = visibleToFriends(places);
  const droppedTags: string[] = [];
  const pref = visible.some((p) => prefOf(p) === filter.pref) ? filter.pref : "";
  if (filter.pref && !pref) droppedTags.push(prefLabel(filter.pref));
  const area = filter.area.filter((name) => {
    const exists = visible.some((p) => p.area === name);
    if (!exists) droppedTags.push(name);
    return exists;
  });
  const keep = (kind: "genre" | "scene") =>
    filter[kind].filter((tag) => {
      const exists = visible.some((p) => p.tags[kind].includes(tag));
      if (!exists) droppedTags.push(tag);
      return exists;
    });
  const q = filter.q.trim();
  const textHasMatch = q !== "" && applyFilter(visible, { q, pref: "", area: [], genre: [], scene: [] }).length > 0;
  const sent: Filter = { q: textHasMatch ? filter.q : "", pref, area, genre: keep("genre"), scene: keep("scene") };
  // 数えるのは元の条件。外した条件で数えると、0 件のはずの条件が「全部見える」リンクになってしまう
  return { filter: sent, count: applyFilter(visible, filter).length, droppedTags, droppedText: q !== "" && !textHasMatch ? q : null };
}

if (import.meta.vitest) {
  const { expect, it } = import.meta.vitest;

  it("shows wants through a list link, but not through a friend link", () => {
    const places = [
      { id: "shared", status: "went", visibility: "friends" },
      { id: "private", status: "went", visibility: "private" },
      { id: "want", status: "want", visibility: "private" },
    ] as AnyPlace[];
    expect(visibleInListLink(places).map((p) => p.id)).toEqual(["shared", "want"]);
    expect(visibleToFriends(places).map((p) => p.id)).toEqual(["shared"]);
  });
}
