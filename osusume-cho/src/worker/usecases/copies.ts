import type { DeadLink } from "../domain/errors";
import { type FriendToken, PlaceId, type UserId } from "../domain/ids";
import type { Place } from "../domain/place";
import { err, ok, type Result } from "../domain/result";
import { wantFromShared } from "../domain/sharedBook";
import type { FriendLinksPort } from "../ports/friendLinks";
import type { PlacesPort } from "../ports/places";
import type { SharedBookPort } from "../ports/sharedBook";
import type { NewId, Now } from "../ports/system";

/** どの友達リンクの、どの場所を足すか。中身は受け取らない（リンクから見えるものを、サーバーが写す） */
export interface CopyRequest {
  readonly token: FriendToken;
  readonly placeId: PlaceId;
}

export interface Copied {
  readonly place: Place;
  /** 前に足してあれば false。place は、そのときの場所 */
  readonly added: boolean;
}

/** 友達の場所を、自分の「行きたい」に足す。自分のリンクには足すものが無いので、使えないリンクと同じ */
export const copyPlace =
  ({ ownerOf, read, places, newId, now }: {
    ownerOf: FriendLinksPort["ownerOf"];
    read: SharedBookPort["read"];
    places: Pick<PlacesPort, "addCopy" | "find">;
    newId: NewId;
    now: Now;
  }) =>
  async (viewer: UserId, { token, placeId }: CopyRequest): Promise<Result<Copied, DeadLink>> => {
    const owner = await ownerOf(token);
    if (!owner || owner === viewer) return err({ kind: "dead_link" });
    // 友達の画面と同じ口から読む。隠した場所は、ここに入ってこない
    const book = await read(owner);
    const source = book.places.find((place) => place.id === placeId);
    if (!source) return err({ kind: "dead_link" });

    const want = wantFromShared(source, book.ownerName, PlaceId(newId()), now());
    const id = await places.addCopy(viewer, want, source.id);
    const place = await places.find(viewer, id);
    return place ? ok({ place, added: id === want.id }) : err({ kind: "dead_link" });
  };
