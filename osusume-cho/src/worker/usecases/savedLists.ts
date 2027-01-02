import type { DeadLink } from "../domain/errors";
import type { ListId, ListToken, PhotoId, PlaceId, UserId } from "../domain/ids";
import type { StoredPhoto } from "../domain/photo";
import { err, ok, type Result } from "../domain/result";
import type { PlaceMemo, SavedList, SavedMemo } from "../domain/savedList";
import type { SharedListBook } from "../domain/sharedBook";
import type { ListLinksPort } from "../ports/listLinks";
import type { SavedListsPort } from "../ports/savedLists";
import type { SharedBookPort } from "../ports/sharedBook";
import type { Now } from "../ports/system";
import type { openListLink } from "./listLinks";

const DEAD: DeadLink = { kind: "dead_link" };

export type TokenHash = (token: string) => Promise<string>;

interface Reading {
  linkOf: ListLinksPort["linkOf"];
  readList: SharedBookPort["readList"];
  hash: TokenHash;
}

/**
 * 保存したリストの、いま見えるもの。保存したときのリンクが今も使えるときだけ。
 * 止めた・作り直した・消した・見える場所が無い、はどれも null
 */
const liveBook =
  ({ linkOf, readList, hash }: Reading) =>
  async (saved: SavedList): Promise<{ owner: UserId; book: SharedListBook } | null> => {
    const link = await linkOf(saved.listId);
    if (!link || (await hash(link.token)) !== saved.tokenHash) return null;
    const book = await readList(link.owner, saved.listId);
    return book && { owner: link.owner, book };
  };

/** リンクのリストを保存する。自分のリストは保存できない（使えないリンクと同じ答え） */
export const saveList =
  ({ openList, saved, hash, now }: { openList: ReturnType<typeof openListLink>; saved: Pick<SavedListsPort, "save">; hash: TokenHash; now: Now }) =>
  async (viewer: UserId, token: ListToken): Promise<Result<ListId, DeadLink>> => {
    const opened = await openList(token);
    if (!opened.ok) return opened;
    const { owner, book } = opened.value;
    if (owner === viewer) return err(DEAD);
    await saved.save(viewer, book.list.id, await hash(token), now());
    return ok(book.list.id);
  };

/** このリンクで保存してあるか。作り直したリンクは、もう一度保存すると自分のメモがつながる */
export const savedWith =
  ({ saved, hash }: { saved: Pick<SavedListsPort, "find">; hash: TokenHash }) =>
  async (viewer: UserId, listId: ListId, token: ListToken): Promise<boolean> =>
    (await saved.find(viewer, listId))?.tokenHash === (await hash(token));

export const listSaved =
  ({ saved, ...reading }: Reading & { saved: Pick<SavedListsPort, "list"> }) =>
  async (viewer: UserId) => {
    const live = liveBook(reading);
    return Promise.all((await saved.list(viewer)).map(async (item) => ({ saved: item, book: (await live(item))?.book ?? null })));
  };

/** 保存した1件。中身が見えなくても、自分のメモは返す */
export const openSaved =
  ({ saved, ...reading }: Reading & { saved: Pick<SavedListsPort, "find"> }) =>
  async (viewer: UserId, listId: ListId): Promise<Result<{ saved: SavedList; live: { owner: UserId; book: SharedListBook } | null }, DeadLink>> => {
    const item = await saved.find(viewer, listId);
    return item ? ok({ saved: item, live: await liveBook(reading)(item) }) : err(DEAD);
  };

/** リスト全体のメモ。中身が見えなくなったあとは、消すことだけできる */
export const writeListMemo =
  ({ open, saved }: { open: ReturnType<typeof openSaved>; saved: Pick<SavedListsPort, "setMemo"> }) =>
  async (viewer: UserId, listId: ListId, memo: SavedMemo): Promise<Result<null, DeadLink>> => {
    const item = await open(viewer, listId);
    if (!item.ok) return item;
    if (memo && !item.value.live) return err(DEAD);
    await saved.setMemo(viewer, listId, memo);
    return ok(null);
  };

/** 場所ごとのメモ。空なら消す。書けるのは、いま見えている場所だけで、名前はそのときの名前を覚える */
export const writePlaceMemo =
  ({ open, saved }: { open: ReturnType<typeof openSaved>; saved: Pick<SavedListsPort, "setPlaceMemo" | "removePlaceMemo"> }) =>
  async (viewer: UserId, listId: ListId, placeId: PlaceId, memo: SavedMemo): Promise<Result<null, DeadLink>> => {
    const item = await open(viewer, listId);
    if (!item.ok) return item;
    if (!memo) {
      await saved.removePlaceMemo(viewer, listId, placeId);
      return ok(null);
    }
    const place = item.value.live?.book.places.find((p) => p.id === placeId);
    if (!place) return err(DEAD);
    const note: PlaceMemo = { placeId, name: place.name, memo };
    await saved.setPlaceMemo(viewer, listId, note);
    return ok(null);
  };

export const savedListPhoto =
  ({ open, findListPhoto }: { open: ReturnType<typeof openSaved>; findListPhoto: SharedBookPort["findListPhoto"] }) =>
  async (viewer: UserId, listId: ListId, photoId: PhotoId): Promise<StoredPhoto | null> => {
    const item = await open(viewer, listId);
    return item.ok && item.value.live ? findListPhoto(item.value.live.owner, listId, photoId) : null;
  };
