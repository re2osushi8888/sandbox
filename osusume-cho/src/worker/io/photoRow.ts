import type { PhotoKey, StoredPhoto } from "../domain/photo";

/** ph は photos */
export const PHOTO_COLUMNS = "ph.r2_key, ph.small_r2_key, ph.content_type";
export interface PhotoRow {
  r2_key: PhotoKey;
  small_r2_key: PhotoKey | null;
  content_type: string;
}
export const toStoredPhoto = (row: PhotoRow): StoredPhoto => ({ key: row.r2_key, smallKey: row.small_r2_key, contentType: row.content_type });
