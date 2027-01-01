import { MAX_PHOTOS_PER_PLACE } from "../domain/photo";
import type { PhotosPort } from "../ports/photos";
import { PHOTO_COLUMNS, type PhotoRow, toStoredPhoto } from "./photoRow";

export const d1Photos = (db: D1Database): PhotosPort => ({
  countIn: async (owner, placeId) => {
    const place = await db
      .prepare("SELECT (SELECT COUNT(*) FROM photos WHERE place_id = p.id) AS count FROM places p WHERE p.id = ? AND p.user_id = ?")
      .bind(placeId, owner)
      .first<{ count: number }>();
    return place?.count ?? null;
  },

  // 同時に送られても上限を超えないよう、数えて入れるのを1文にする。
  // 自分の場所でなければ place_id が NULL になって失敗する（確かめたあとで場所が消えたとき）
  add: async (owner, placeId, { id, key }) => {
    const { meta } = await db
      .prepare(
        `INSERT INTO photos (id, place_id, r2_key, content_type, position)
         SELECT ?1, (SELECT id FROM places WHERE id = ?2 AND user_id = ?5), ?3, 'image/jpeg', COALESCE((SELECT MAX(position) + 1 FROM photos WHERE place_id = ?2), 0)
         WHERE (SELECT COUNT(*) FROM photos WHERE place_id = ?2) < ?4`,
      )
      .bind(id, placeId, key, MAX_PHOTOS_PER_PLACE, owner)
      .run();
    return meta.changes > 0 ? "added" : "full";
  },

  find: async (owner, id) => {
    const row = await db
      .prepare(`SELECT ${PHOTO_COLUMNS} FROM photos ph JOIN places p ON p.id = ph.place_id WHERE ph.id = ? AND p.user_id = ?`)
      .bind(id, owner)
      .first<PhotoRow>();
    return row && toStoredPhoto(row);
  },

  setSmall: async (owner, id, key) => {
    const { meta } = await db
      .prepare("UPDATE photos SET small_r2_key = ? WHERE id = ? AND place_id IN (SELECT id FROM places WHERE user_id = ?)")
      .bind(key, id, owner)
      .run();
    return meta.changes > 0 ? "saved" : "missing";
  },

  remove: async (owner, id) => {
    const row = await db
      .prepare("DELETE FROM photos WHERE id = ? AND place_id IN (SELECT id FROM places WHERE user_id = ?) RETURNING r2_key, small_r2_key, content_type")
      .bind(id, owner)
      .first<PhotoRow>();
    return row && toStoredPhoto(row);
  },
});
