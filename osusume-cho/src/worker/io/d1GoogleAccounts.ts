import type { UserId } from "../domain/ids";
import type { GoogleAccountsPort } from "../ports/google";

export const d1GoogleAccounts = (db: D1Database): GoogleAccountsPort => ({
  find: async ({ sub, email, picture }) => {
    const row = await db.prepare("UPDATE users SET email = ?, picture = ? WHERE google_sub = ? RETURNING id").bind(email, picture, sub).first<{ id: UserId }>();
    return row?.id ?? null;
  },

  link: async (id, { sub, name, email, picture }, now) => {
    await db.prepare("INSERT OR IGNORE INTO users (id, created_at) VALUES (?, ?)").bind(id, now).run();
    const { meta } = await db
      .prepare("UPDATE users SET google_sub = ?, email = ?, picture = ?, name = CASE name WHEN '' THEN ? ELSE name END WHERE id = ? AND google_sub IS NULL")
      .bind(sub, email, picture, name, id)
      .run();
    return meta.changes > 0 ? "linked" : "already_linked";
  },

  add: async (id, { sub, name, email, picture }, now) => {
    await db
      .prepare("INSERT OR IGNORE INTO users (id, name, google_sub, email, picture, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, name, sub, email, picture, now)
      .run();
    return (await db.prepare("SELECT id FROM users WHERE google_sub = ?").bind(sub).first<{ id: UserId }>())!.id;
  },
});
