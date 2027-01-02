import type { FriendId, FriendToken, PlaceId, UserId } from "../domain/ids";
import type { Timestamp } from "../domain/time";
import type { ReceivedPort } from "../ports/received";
import { tokenHash } from "./tokenHash";

interface LiveRow {
  friend_id: FriendId;
  sender_id: UserId;
  token_hash: string;
  token: FriendToken;
  received_at: Timestamp;
  opened_at: Timestamp;
  seen_place_ids: string;
}

// 止めたリンクはここで落とす。作り直したリンクは、トークンのハッシュが合わなくなるので、下で落とす
const LIVE_SQL = `
  SELECT r.friend_id, r.sender_id, r.token_hash, f.token, r.received_at, r.opened_at, r.seen_place_ids
  FROM received_links r JOIN friends f ON f.id = r.friend_id AND f.user_id = r.sender_id
  WHERE r.user_id = ? AND f.revoked_at IS NULL`;

export const d1Received = (db: D1Database): ReceivedPort => ({
  linkByToken: async (token) => {
    const row = await db.prepare("SELECT id, user_id FROM friends WHERE token = ? AND revoked_at IS NULL").bind(token).first<{ id: FriendId; user_id: UserId }>();
    return row && { linkId: row.id, senderId: row.user_id };
  },

  save: async (viewer, { linkId, senderId, token, now, seen }) => {
    await db.batch([
      // 受け取った日時は、初めてのときと、作り直されたリンクを受け取ったときだけ新しくする
      db
        .prepare(
          `INSERT INTO received_links (user_id, friend_id, sender_id, token_hash, received_at, opened_at, seen_place_ids) VALUES (?1, ?2, ?3, ?4, ?5, ?5, '[]')
           ON CONFLICT (user_id, friend_id) DO UPDATE SET
             received_at = CASE WHEN token_hash = excluded.token_hash THEN received_at ELSE excluded.received_at END,
             token_hash = excluded.token_hash`,
        )
        .bind(viewer, linkId, senderId, await tokenHash(token), now),
      db.prepare("UPDATE received_links SET opened_at = ?, seen_place_ids = ? WHERE user_id = ? AND sender_id = ?").bind(now, JSON.stringify(seen), viewer, senderId),
    ]);
  },

  live: async (viewer) => {
    const { results } = await db.prepare(LIVE_SQL).bind(viewer).all<LiveRow>();
    const checked = await Promise.all(results.map(async (row) => ((await tokenHash(row.token)) === row.token_hash ? row : null)));
    return checked.flatMap((row) =>
      row
        ? [{ linkId: row.friend_id, senderId: row.sender_id, token: row.token, receivedAt: row.received_at, openedAt: row.opened_at, seen: JSON.parse(row.seen_place_ids) as PlaceId[] }]
        : [],
    );
  },

  removeSender: async (viewer, linkId) => {
    await db
      .prepare("DELETE FROM received_links WHERE user_id = ?1 AND sender_id = (SELECT sender_id FROM received_links WHERE user_id = ?1 AND friend_id = ?2)")
      .bind(viewer, linkId)
      .run();
  },
});
