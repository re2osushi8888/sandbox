import { PhotoId } from "../domain/ids";
import { MAX_PHOTOS_PER_PLACE, type PhotoKey, UNSIZED_BYTES } from "../domain/photo";
import type { PhotosPort } from "../ports/photos";
import { CLEAR_AI_MARK } from "./d1Places";
import { PHOTO_COLUMNS, type PhotoRow, toStoredPhoto } from "./photoRow";

/** 全員の分の合計バイト */
const STORED = `(SELECT COALESCE(SUM(CASE WHEN bytes IS NULL THEN ${UNSIZED_BYTES} ELSE bytes + small_bytes END), 0) FROM photos)`;
/** ?1 の人の枚数 */
const MINE = "(SELECT COUNT(*) FROM photos ph JOIN places p ON p.id = ph.place_id WHERE p.user_id = ?1)";

export const d1Photos = (db: D1Database): PhotosPort => ({
  countIn: async (owner, placeId) => {
    const place = await db
      .prepare("SELECT (SELECT COUNT(*) FROM photos WHERE place_id = p.id) AS count FROM places p WHERE p.id = ? AND p.user_id = ?")
      .bind(placeId, owner)
      .first<{ count: number }>();
    return place?.count ?? null;
  },

  usage: async (owner) => (await db.prepare(`SELECT ${MINE} AS mine, ${STORED} AS stored /* user_id */`).bind(owner).first<{ mine: number; stored: number }>())!,

  unsized: async (limit) => {
    const { results } = await db
      .prepare("SELECT id, r2_key, small_r2_key FROM photos WHERE bytes IS NULL LIMIT ?")
      .bind(limit)
      .all<{ id: string; r2_key: string; small_r2_key: string | null }>();
    return results.map((r) => ({ id: PhotoId(r.id), key: r.r2_key as PhotoKey, smallKey: r.small_r2_key as PhotoKey | null }));
  },

  setSizes: async (id, bytes, smallBytes) => {
    await db
      .prepare("UPDATE photos SET bytes = ?, small_bytes = ? WHERE id = ? AND bytes IS NULL")
      .bind(bytes, smallBytes, id)
      .run();
  },

  // 同時に送られても上限を超えないよう、数えて入れるのを1文にする。
  // 自分の場所でなければ place_id が NULL になって失敗する（確かめたあとで場所が消えたとき）
  add: async (owner, placeId, { id, key, bytes }, limits) => {
    const [{ meta }] = (await db.batch([
      db
        .prepare(
          `INSERT INTO photos (id, place_id, r2_key, content_type, position, bytes)
           SELECT ?2, (SELECT id FROM places WHERE id = ?3 AND user_id = ?1), ?4, 'image/jpeg', COALESCE((SELECT MAX(position) + 1 FROM photos WHERE place_id = ?3), 0), ?5
           WHERE (SELECT COUNT(*) FROM photos WHERE place_id = ?3) < ?6 AND ${MINE} < ?7 AND ${STORED} + ?5 <= ?8`,
        )
        .bind(owner, id, placeId, key, bytes, MAX_PHOTOS_PER_PLACE, limits.perUser, limits.storedBytes),
      // 写真を足したら、持ち主が確認した場所
      db.prepare(`${CLEAR_AI_MARK} id = ? AND user_id = ? AND EXISTS (SELECT 1 FROM photos WHERE id = ?)`).bind(placeId, owner, id),
    ])) as [D1Result];
    if (meta.changes > 0) return "added";
    // 断った理由を調べる。書き込みは上の1文で決まっていて、ここは言い分けだけ
    const why = await db
      .prepare(`SELECT (SELECT COUNT(*) FROM photos WHERE place_id = ?2) AS here, ${MINE} AS mine /* user_id */`)
      .bind(owner, placeId)
      .first<{ here: number; mine: number }>();
    if (why!.here >= MAX_PHOTOS_PER_PLACE) return "full";
    return why!.mine >= limits.perUser ? "user_full" : "storage_full";
  },

  find: async (owner, id) => {
    const row = await db
      .prepare(`SELECT ${PHOTO_COLUMNS} FROM photos ph JOIN places p ON p.id = ph.place_id WHERE ph.id = ? AND p.user_id = ?`)
      .bind(id, owner)
      .first<PhotoRow>();
    return row && toStoredPhoto(row);
  },

  setSmall: async (owner, id, key, bytes, limits) => {
    const { meta } = await db
      .prepare(
        `UPDATE photos SET small_r2_key = ?3, small_bytes = ?4
         WHERE id = ?2 AND place_id IN (SELECT id FROM places WHERE user_id = ?1)
           AND (?4 <= small_bytes OR ${STORED} + (CASE WHEN bytes IS NULL THEN 0 ELSE ?4 - small_bytes END) <= ?5)`,
      )
      .bind(owner, id, key, bytes, limits.storedBytes)
      .run();
    if (meta.changes > 0) return "saved";
    const mine = await db.prepare("SELECT 1 FROM photos ph JOIN places p ON p.id = ph.place_id WHERE ph.id = ? AND p.user_id = ?").bind(id, owner).first();
    return mine ? "storage_full" : "missing";
  },

  remove: async (owner, id) => {
    const row = await db
      .prepare("DELETE FROM photos WHERE id = ? AND place_id IN (SELECT id FROM places WHERE user_id = ?) RETURNING r2_key, small_r2_key, content_type")
      .bind(id, owner)
      .first<PhotoRow>();
    return row && toStoredPhoto(row);
  },
});
