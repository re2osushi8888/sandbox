import { FriendId, PhotoId, PlaceId, UserId } from "./ids";
import type { SharedPlace } from "./sharedBook";
import { Timestamp } from "./time";

// 受け取った帳面（友達のリンクを、ログインした人が開いたもの）の決まり

/** いまも使えるリンクの受け取り1件 */
export interface ReceivedLink {
  readonly linkId: FriendId;
  readonly senderId: UserId;
  readonly receivedAt: Timestamp;
  readonly openedAt: Timestamp;
  /** 最後に開いたときに見えていた場所 */
  readonly seen: readonly PlaceId[];
}

/** 一覧の1人分。中身は、いまの見え方から作る */
export interface ReceivedBook {
  readonly linkId: FriendId;
  readonly name: string;
  readonly places: number;
  /** 最後に開いたあとに見えるようになった場所の数 */
  readonly added: number;
  readonly photoIds: readonly PhotoId[];
  readonly openedAt: Timestamp;
}

const PREVIEW_PHOTOS = 3;

/** 同じ人のリンクがいくつあっても、1人1件。最後に受け取ったリンクを使う（渡すのは使えるものだけ） */
export function onePerSender(links: readonly ReceivedLink[]): ReceivedLink[] {
  const chosen = new Map<UserId, ReceivedLink>();
  for (const link of links) {
    const other = chosen.get(link.senderId);
    if (!other || link.receivedAt > other.receivedAt) chosen.set(link.senderId, link);
  }
  return [...chosen.values()];
}

/** places は友達に見える場所だけ（新しい順）。写真は、写真のある場所の1枚目を3つまで */
export function receivedBook(link: ReceivedLink, name: string, places: readonly SharedPlace[]): ReceivedBook {
  const seen = new Set(link.seen);
  return {
    linkId: link.linkId,
    name,
    places: places.length,
    added: places.filter((place) => !seen.has(place.id)).length,
    photoIds: places.flatMap((place) => place.photoIds.slice(0, 1)).slice(0, PREVIEW_PHOTOS),
    openedAt: link.openedAt,
  };
}

/** 新着のある人が先。その中は、最近開いた順 */
export const inListOrder = (books: readonly ReceivedBook[]): ReceivedBook[] =>
  [...books].sort((a, b) => Number(b.added > 0) - Number(a.added > 0) || b.openedAt.localeCompare(a.openedAt));

if (import.meta.vitest) {
  const { describe, expect, it } = import.meta.vitest;
  const at = (day: number) => Timestamp(new Date(Date.UTC(2026, 0, day)));
  const link = (id: string, sender: string, received: number, opened = received, seen: string[] = []): ReceivedLink => ({
    linkId: FriendId(id), senderId: UserId(sender), receivedAt: at(received), openedAt: at(opened), seen: seen.map(PlaceId),
  });
  const place = (id: string, photos: string[] = []) => ({ id: PlaceId(id), photoIds: photos.map(PhotoId) }) as unknown as SharedPlace;

  describe("received books", () => {
    it("keeps the most recently received link of each sender", () => {
      const got = onePerSender([link("old", "alice", 1), link("new", "alice", 3), link("mid", "alice", 2), link("b", "bob", 1)]);
      expect(got.map((l) => l.linkId)).toEqual(["new", "b"]);
    });

    it("counts places not seen at the last open, and takes one photo from up to 3 places", () => {
      const places = [place("p5", ["a", "a2"]), place("p4"), place("p3", ["b"]), place("p2", ["c"]), place("p1", ["d"])];
      expect(receivedBook(link("l", "alice", 1, 1, ["p1", "p2", "gone"]), "アリス", places)).toEqual({
        linkId: "l", name: "アリス", places: 5, added: 3, photoIds: ["a", "b", "c"], openedAt: at(1),
      });
    });

    it("puts books with new places first, then the most recently opened", () => {
      const book = (id: string, added: number, opened: number) => ({ ...receivedBook(link(id, id, 1, opened), id, []), added });
      expect(inListOrder([book("a", 0, 5), book("b", 2, 1), book("c", 0, 9), book("d", 1, 3)]).map((b) => b.linkId)).toEqual(["d", "b", "c", "a"]);
    });
  });
}
