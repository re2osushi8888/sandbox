import type { SessionToken, UserId } from "../domain/ids";
import type { Timestamp } from "../domain/time";
import type { SessionsPort } from "../ports/login";
import { tokenHash } from "./tokenHash";

/** null は、どの行とも合わない "" */
const hashOf = async (token: SessionToken | null): Promise<string> => (token ? tokenHash(token) : "");

export const d1Sessions = (db: D1Database): SessionsPort => ({
  start: async ({ token, userId, expiresAt }, { replacing, now }) => {
    await db.batch([
      db.prepare("DELETE FROM sessions WHERE token_hash = ? OR expires_at <= ?").bind(await hashOf(replacing), now),
      db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(await hashOf(token), userId, expiresAt),
    ]);
  },

  find: async (token, now) => {
    const row = await db
      .prepare("SELECT user_id, expires_at FROM sessions WHERE token_hash = ? AND expires_at > ?")
      .bind(await hashOf(token), now)
      .first<{ user_id: UserId; expires_at: Timestamp }>();
    return row && { token, userId: row.user_id, expiresAt: row.expires_at };
  },

  extend: async (token, expiresAt) => {
    const { meta } = await db.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").bind(expiresAt, await hashOf(token)).run();
    return meta.changes > 0 ? "extended" : "missing";
  },

  end: async (token) => {
    await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await hashOf(token)).run();
  },

  endOthers: async (id, keep) => {
    await db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").bind(id, await hashOf(keep)).run();
  },
});
