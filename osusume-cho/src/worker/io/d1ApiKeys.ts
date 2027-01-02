import { type ApiKey, ApiKeyId, type KeyName } from "../domain/apiKey";
import { UserId } from "../domain/ids";
import type { Timestamp } from "../domain/time";
import type { ApiKeysPort } from "../ports/apiKeys";

interface KeyRow {
  id: string;
  name: KeyName;
  can_edit: number;
  created_at: Timestamp;
  last_used_at: Timestamp | null;
}

const toKey = (row: KeyRow): ApiKey => ({ id: ApiKeyId(row.id), name: row.name, canEdit: row.can_edit === 1, createdAt: row.created_at, lastUsedAt: row.last_used_at });

export const d1ApiKeys = (db: D1Database): ApiKeysPort => ({
  list: async (owner) => {
    const { results } = await db.prepare("SELECT id, name, can_edit, created_at, last_used_at FROM api_keys WHERE user_id = ? ORDER BY created_at DESC, id DESC").bind(owner).all<KeyRow>();
    return results.map(toKey);
  },

  add: async (owner, { id, name, hash, createdAt }, max) => {
    const { meta } = await db
      .prepare("INSERT INTO api_keys (id, user_id, name, hash, created_at) SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM api_keys WHERE user_id = ?2) < ?6")
      .bind(id, owner, name, hash, createdAt, max)
      .run();
    return meta.changes > 0 ? "added" : "full";
  },

  setCanEdit: async (owner, id, canEdit) => {
    const { meta } = await db.prepare("UPDATE api_keys SET can_edit = ? WHERE id = ? AND user_id = ?").bind(canEdit ? 1 : 0, id, owner).run();
    return meta.changes > 0 ? "saved" : "missing";
  },

  remove: async (owner, id) => {
    const { meta } = await db.prepare("DELETE FROM api_keys WHERE id = ? AND user_id = ?").bind(id, owner).run();
    return meta.changes > 0 ? "removed" : "missing";
  },

  use: async (hash, now, windowStart) => {
    const row = await db
      .prepare(
        `UPDATE api_keys SET
           window_count = CASE WHEN window_start > ?3 THEN window_count + 1 ELSE 1 END,
           window_start = CASE WHEN window_start > ?3 THEN window_start ELSE ?2 END,
           last_used_at = ?2
         WHERE hash = ?1
         RETURNING id, user_id, name, can_edit, window_count`,
      )
      .bind(hash, now, windowStart)
      .first<{ id: string; user_id: string; name: KeyName; can_edit: number; window_count: number }>();
    return row && { userId: UserId(row.user_id), keyId: ApiKeyId(row.id), name: row.name, canEdit: row.can_edit === 1, count: row.window_count };
  },
});
