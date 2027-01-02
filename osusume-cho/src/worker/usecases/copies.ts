import type { DeadLink } from "../domain/errors";
import { type FriendToken, type ListId, type ListToken, PlaceId, type UserId } from "../domain/ids";
import type { Note, Place } from "../domain/place";
import { err, ok, type Result } from "../domain/result";
import { type ListedPlace, wantFromShared } from "../domain/sharedBook";
import type { FriendLinksPort } from "../ports/friendLinks";
import type { PlacesPort } from "../ports/places";
import type { SavedListsPort } from "../ports/savedLists";
import type { SharedBookPort } from "../ports/sharedBook";
import type { NewId, Now } from "../ports/system";
import type { openListLink } from "./listLinks";
import type { openSaved } from "./savedLists";

/** どのリンクの、どの場所を足すか。中身は受け取らない（リンクから見えるものを、サーバーが写す） */
export type CopyRequest = { readonly placeId: PlaceId } & ({ readonly token: FriendToken } | { readonly listToken: ListToken } | { readonly savedListId: ListId });

export interface Copied {
  readonly place: Place;
  /** 前に足してあれば false。place は、そのときの場所 */
  readonly added: boolean;
}

/** 友達の場所を、自分の「行きたい」に足す。自分のリンクには足すものが無いので、使えないリンクと同じ */
export const copyPlace =
  ({ ownerOf, read, openList, openSaved: openSavedList, findSaved, places, newId, now }: {
    ownerOf: FriendLinksPort["ownerOf"];
    read: SharedBookPort["read"];
    openList: ReturnType<typeof openListLink>;
    openSaved: ReturnType<typeof openSaved>;
    findSaved: SavedListsPort["find"];
    places: Pick<PlacesPort, "addCopy" | "find">;
    newId: NewId;
    now: Now;
  }) =>
  async (viewer: UserId, request: CopyRequest): Promise<Result<Copied, DeadLink>> => {
    // 友達の画面と同じ口から読む。隠した場所は、ここに入ってこない
    let shared: { owner: UserId; book: { ownerName: string; places: readonly ListedPlace[] }; listId?: ListId } | null;
    if ("listToken" in request) {
      const opened = await openList(request.listToken);
      shared = opened.ok ? { ...opened.value, listId: opened.value.book.list.id } : null;
    } else if ("savedListId" in request) {
      const opened = await openSavedList(viewer, request.savedListId);
      shared = opened.ok && opened.value.live ? { ...opened.value.live, listId: request.savedListId } : null;
    } else {
      const owner = await ownerOf(request.token);
      shared = owner && owner !== viewer ? { owner, book: await read(owner) } : null;
    }
    if (!shared || shared.owner === viewer) return err({ kind: "dead_link" });
    const { book } = shared;
    const source = book.places.find((place) => place.id === request.placeId);
    if (!source) return err({ kind: "dead_link" });

    // 保存したリストのその場所に自分のメモがあれば、足した「行きたい」の一言にする
    const saved = shared.listId === undefined ? null : await findSaved(viewer, shared.listId);
    const memo = saved?.placeMemos.find((m) => m.placeId === source.id)?.memo;
    const copy = wantFromShared(source, book.ownerName, PlaceId(newId()), now());
    const want = memo ? { ...copy, note: memo as string as Note } : copy;
    const id = await places.addCopy(viewer, want, source.id);
    const place = await places.find(viewer, id);
    return place ? ok({ place, added: id === want.id }) : err({ kind: "dead_link" });
  };
