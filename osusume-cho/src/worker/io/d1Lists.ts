import type { ListId, PlaceId, UserId } from "../domain/ids";
import type { ListName, PlaceList } from "../domain/list";
import type { ListsPort } from "../ports/lists";
import { CLEAR_AI_MARK } from "./d1Places";

export interface ListRow {
  id: ListId;
  name: ListName;
  place_ids: string;
}

/** 1人分のリストと、その中の場所。最初の ? は持ち主。visible は中の場所（p）に付ける条件。友達向けは d1SharedBook.ts が渡す */
export const listsSql = (visible: string, and = "") => `
  SELECT l.id, l.name,
    (SELECT json_group_array(id) FROM (
      SELECT p.id FROM list_places lp JOIN places p ON p.id = lp.place_id
      WHERE lp.list_id = l.id AND p.user_id = l.user_id AND ${visible} ORDER BY lp.position, p.id)) AS place_ids
  FROM lists l WHERE l.user_id = ? ${and}
  ORDER BY l.created_at DESC, l.id DESC`;

export const toPlaceList = ({ id, name, place_ids }: ListRow): PlaceList => ({ id, name, placeIds: JSON.parse(place_ids) as PlaceId[] });

// 自分のリストには「行った」も「行きたい」も入る
const ANY = "TRUE";

export const d1Lists = (db: D1Database): ListsPort => {
  /** 中身を丸ごと入れ替える。無くなった場所と、ほかの人の場所は入れない */
  const replacePlaces = (owner: UserId, id: ListId, placeIds: readonly PlaceId[]) => [
    // 持ち主が新しく入れた場所は、確認したとみなす
    db
      .prepare(`${CLEAR_AI_MARK} user_id = ?1 AND id IN (SELECT value FROM json_each(?2)) AND id NOT IN (SELECT place_id FROM list_places WHERE list_id = ?3)`)
      .bind(owner, JSON.stringify(placeIds), id),
    db.prepare("DELETE FROM list_places WHERE list_id IN (SELECT id FROM lists WHERE id = ? AND user_id = ?)").bind(id, owner),
    db
      .prepare(
        `INSERT INTO list_places (list_id, place_id, position)
         SELECT l.id, p.id, j.key FROM json_each(?) j JOIN places p ON p.id = j.value JOIN lists l ON l.id = ? AND l.user_id = p.user_id
         WHERE p.user_id = ?`,
      )
      .bind(JSON.stringify(placeIds), id, owner),
  ];

  return {
    list: async (owner) => {
      const { results } = await db.prepare(listsSql(ANY)).bind(owner).all<ListRow>();
      return results.map(toPlaceList);
    },

    find: async (owner, id) => {
      const row = await db.prepare(listsSql(ANY, "AND l.id = ?")).bind(owner, id).first<ListRow>();
      return row && toPlaceList(row);
    },

    add: async (owner, { id, name, placeIds, createdAt }) => {
      await db.batch([
        db.prepare("INSERT INTO lists (id, user_id, name, created_at) VALUES (?, ?, ?, ?)").bind(id, owner, name, createdAt),
        ...replacePlaces(owner, id, placeIds),
      ]);
    },

    update: async (owner, id, { name, placeIds }) => {
      const statements = [
        ...(name === undefined ? [] : [db.prepare("UPDATE lists SET name = ? WHERE id = ? AND user_id = ?").bind(name, id, owner)]),
        ...(placeIds === undefined ? [] : replacePlaces(owner, id, placeIds)),
      ];
      if (statements.length) await db.batch(statements);
    },

    remove: async (owner, id) => {
      const { meta } = await db.prepare("DELETE FROM lists WHERE id = ? AND user_id = ?").bind(id, owner).run();
      return meta.changes > 0 ? "removed" : "missing";
    },

    choose: async (owner, { id }, listIds) => {
      const ids = JSON.stringify(listIds);
      await db.batch([
        db.prepare(`${CLEAR_AI_MARK} id = ? AND user_id = ?`).bind(id, owner),
        db
          .prepare(
            `DELETE FROM list_places WHERE place_id IN (SELECT id FROM places WHERE id = ? AND user_id = ?)
             AND list_id NOT IN (SELECT value FROM json_each(?))`,
          )
          .bind(id, owner, ids),
        db
          .prepare(
            `INSERT OR IGNORE INTO list_places (list_id, place_id, position)
             SELECT l.id, p.id, (SELECT COALESCE(MAX(position) + 1, 0) FROM list_places WHERE list_id = l.id)
             FROM json_each(?) j JOIN lists l ON l.id = j.value JOIN places p ON p.id = ? AND p.user_id = l.user_id
             WHERE p.user_id = ?`,
          )
          .bind(ids, id, owner),
      ]);
    },
  };
};
