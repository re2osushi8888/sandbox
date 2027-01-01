import type { LinkName } from "../domain/friendLink";
import type { FriendId, FriendToken, UserId } from "../domain/ids";
import type { Timestamp } from "../domain/time";
import type { FriendLinksPort } from "../ports/friendLinks";

interface LinkRow<Revoked> {
  id: FriendId;
  name: LinkName;
  token: FriendToken;
  created_at: Timestamp;
  revoked_at: Revoked;
}
const COLUMNS = "id, name, token, created_at, revoked_at";
const toLink = <Revoked>(row: LinkRow<Revoked>) => ({ id: row.id, name: row.name, token: row.token, createdAt: row.created_at, revokedAt: row.revoked_at });

export const d1FriendLinks = (db: D1Database): FriendLinksPort => ({
  list: async (owner) => {
    const { results } = await db
      .prepare(`SELECT ${COLUMNS} FROM friends WHERE user_id = ? ORDER BY created_at DESC, id DESC`)
      .bind(owner)
      .all<LinkRow<null> | LinkRow<Timestamp>>();
    return results.map((row) => (row.revoked_at === null ? toLink<null>(row) : toLink<Timestamp>(row)));
  },

  add: async (owner, { id, name, token, createdAt }) => {
    await db.prepare("INSERT INTO friends (id, user_id, name, token, created_at) VALUES (?, ?, ?, ?, ?)").bind(id, owner, name, token, createdAt).run();
  },

  revoke: async (owner, id, now) => {
    const row = await db
      .prepare(`UPDATE friends SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND user_id = ? RETURNING ${COLUMNS}`)
      .bind(now, id, owner)
      .first<LinkRow<Timestamp>>();
    return row && toLink(row);
  },

  reissue: async (owner, id, token) => {
    const row = await db
      .prepare(`UPDATE friends SET token = ?, revoked_at = NULL WHERE id = ? AND user_id = ? RETURNING ${COLUMNS}`)
      .bind(token, id, owner)
      .first<LinkRow<null>>();
    return row && toLink(row);
  },

  ownerOf: async (token) => {
    const row = await db.prepare("SELECT user_id FROM friends WHERE token = ? AND revoked_at IS NULL").bind(token).first<{ user_id: UserId }>();
    return row?.user_id ?? null;
  },
});
