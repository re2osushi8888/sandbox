import type { ListId, PlaceId } from "../domain/ids";
import type { PlaceName } from "../domain/place";
import type { SavedList, SavedMemo } from "../domain/savedList";
import type { SavedListsPort } from "../ports/savedLists";

interface Row {
  list_id: ListId;
  token_hash: string;
  memo: SavedMemo;
  place_memos: string;
}

const SELECT = `
  SELECT s.list_id, s.token_hash, s.memo,
    (SELECT json_group_array(json_object('placeId', place_id, 'name', place_name, 'memo', memo)) FROM (
      SELECT * FROM saved_place_memos m WHERE m.user_id = s.user_id AND m.list_id = s.list_id ORDER BY m.place_name, m.place_id)) AS place_memos
  FROM saved_lists s WHERE s.user_id = ?`;

const toSaved = (row: Row): SavedList => ({
  listId: row.list_id,
  tokenHash: row.token_hash,
  memo: row.memo,
  placeMemos: JSON.parse(row.place_memos) as { placeId: PlaceId; name: PlaceName; memo: SavedMemo }[],
});

export const d1SavedLists = (db: D1Database): SavedListsPort => ({
  list: async (viewer) => {
    const { results } = await db.prepare(`${SELECT} ORDER BY s.saved_at DESC, s.list_id DESC`).bind(viewer).all<Row>();
    return results.map(toSaved);
  },

  find: async (viewer, listId) => {
    const row = await db.prepare(`${SELECT} AND s.list_id = ?`).bind(viewer, listId).first<Row>();
    return row && toSaved(row);
  },

  save: async (viewer, listId, tokenHash, now) => {
    await db
      .prepare(
        `INSERT INTO saved_lists (user_id, list_id, token_hash, saved_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, list_id) DO UPDATE SET token_hash = excluded.token_hash`,
      )
      .bind(viewer, listId, tokenHash, now)
      .run();
  },

  setMemo: async (viewer, listId, memo) => {
    await db.prepare("UPDATE saved_lists SET memo = ? WHERE user_id = ? AND list_id = ?").bind(memo, viewer, listId).run();
  },

  setPlaceMemo: async (viewer, listId, { placeId, name, memo }) => {
    await db
      .prepare(
        `INSERT INTO saved_place_memos (user_id, list_id, place_id, place_name, memo)
         SELECT user_id, list_id, ?, ?, ? FROM saved_lists WHERE user_id = ? AND list_id = ?
         ON CONFLICT (user_id, list_id, place_id) DO UPDATE SET place_name = excluded.place_name, memo = excluded.memo`,
      )
      .bind(placeId, name, memo, viewer, listId)
      .run();
  },

  removePlaceMemo: async (viewer, listId, placeId) => {
    await db.prepare("DELETE FROM saved_place_memos WHERE user_id = ? AND list_id = ? AND place_id = ?").bind(viewer, listId, placeId).run();
  },

  remove: async (viewer, listId) => {
    await db.prepare("DELETE FROM saved_lists WHERE user_id = ? AND list_id = ?").bind(viewer, listId).run();
  },
});
