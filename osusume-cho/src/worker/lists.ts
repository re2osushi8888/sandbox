import type { PlaceList } from "../shared/types";
import { ownerNotFound } from "./http";

// リスト。入れられるのは「行った」の場所だけ（「行きたい」に戻した場所は places.ts が外す）。
// 中の場所は id の並びで受け取り、その順番を position として持つ

interface ListRow {
  id: string;
  name: string;
  place_ids: string;
}

/** 1人分のリストと、その中の場所。最初の ? は持ち主。visible は中の場所（p）に付ける条件。友達向けは friends.ts が渡す */
export const listsSql = (visible: string, and = "") => `
  SELECT l.id, l.name,
    (SELECT json_group_array(id) FROM (
      SELECT p.id FROM list_places lp JOIN places p ON p.id = lp.place_id
      WHERE lp.list_id = l.id AND p.user_id = l.user_id AND ${visible} ORDER BY lp.position, p.id)) AS place_ids
  FROM lists l WHERE l.user_id = ? ${and}
  ORDER BY l.created_at DESC, l.id DESC`;

export const toPlaceList = (row: unknown): PlaceList => {
  const { id, name, place_ids } = row as ListRow;
  return { id, name, placeIds: JSON.parse(place_ids) as string[] };
};

const WENT = "p.status = 'went'";

export async function getLists(db: D1Database, userId: string): Promise<PlaceList[]> {
  const { results } = await db.prepare(listsSql(WENT)).bind(userId).all();
  return results.map(toPlaceList);
}

async function getList(db: D1Database, userId: string, id: string): Promise<PlaceList> {
  const row = await db.prepare(listsSql(WENT, "AND l.id = ?")).bind(userId, id).first();
  if (!row) throw ownerNotFound("このリスト");
  return toPlaceList(row);
}

/** 中身を丸ごと入れ替える。無くなった場所と「行きたい」の場所は入れない */
const replacePlaces = (db: D1Database, listId: string, placeIds: string[]) => [
  db.prepare("DELETE FROM list_places WHERE list_id = ?").bind(listId),
  db
    .prepare(
      `INSERT INTO list_places (list_id, place_id, position)
       SELECT l.id, p.id, j.key FROM json_each(?) j JOIN places p ON p.id = j.value JOIN lists l ON l.id = ? AND l.user_id = p.user_id WHERE ${WENT}`,
    )
    .bind(JSON.stringify(placeIds), listId),
];

export async function createList(db: D1Database, userId: string, name: string, placeIds: string[]): Promise<PlaceList> {
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare("INSERT INTO lists (id, user_id, name, created_at) VALUES (?, ?, ?, ?)").bind(id, userId, name, new Date().toISOString()),
    ...replacePlaces(db, id, placeIds),
  ]);
  return getList(db, userId, id);
}

export async function updateList(db: D1Database, userId: string, id: string, patch: { name?: string; placeIds?: string[] }): Promise<PlaceList> {
  await getList(db, userId, id);
  await db.batch([
    ...(patch.name === undefined ? [] : [db.prepare("UPDATE lists SET name = ? WHERE id = ?").bind(patch.name, id)]),
    ...(patch.placeIds === undefined ? [] : replacePlaces(db, id, patch.placeIds)),
  ]);
  return getList(db, userId, id);
}

/** 1つの場所（自分のものか確かめてから渡す）を入れるリストを選び直す。新しく入れるリストでは最後に並び、もう入っているリストの順番は変えない */
export async function setPlaceLists(db: D1Database, placeId: string, listIds: string[]): Promise<void> {
  const ids = JSON.stringify(listIds);
  await db.batch([
    db.prepare("DELETE FROM list_places WHERE place_id = ? AND list_id NOT IN (SELECT value FROM json_each(?))").bind(placeId, ids),
    db
      .prepare(
        `INSERT OR IGNORE INTO list_places (list_id, place_id, position)
         SELECT l.id, p.id, (SELECT COALESCE(MAX(position) + 1, 0) FROM list_places WHERE list_id = l.id)
         FROM json_each(?) j JOIN lists l ON l.id = j.value JOIN places p ON p.id = ? AND p.user_id = l.user_id WHERE ${WENT}`,
      )
      .bind(ids, placeId),
  ]);
}
