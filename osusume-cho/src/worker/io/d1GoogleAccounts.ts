import type { UserId } from "../domain/ids";
import { err, ok } from "../domain/result";
import type { GoogleAccountsPort } from "../ports/google";
import { isDeadInvitation, spendInvitation } from "./d1Invitations";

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

  add: async ({ invitation }, id, { sub, name, email, picture }, now) => {
    const holder = async () => ok((await db.prepare("SELECT id FROM users WHERE google_sub = ?").bind(sub).first<{ id: UserId }>())!.id);
    if (invitation === null) {
      await db
        .prepare("INSERT OR IGNORE INTO users (id, name, google_sub, email, picture, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(id, name, sub, email, picture, now)
        .run();
      return holder();
    }
    try {
      // 持ち主の帳面は、データを先に移してあれば行がもうある。作るのとつなぐのを分け、どちらでも同じ文で済ませる
      await db.batch([
        await spendInvitation(db, invitation, now),
        db.prepare("INSERT OR IGNORE INTO users (id, created_at) VALUES (?, ?)").bind(id, now),
        db.prepare("UPDATE users SET google_sub = ?, email = ?, picture = ?, name = CASE name WHEN '' THEN ? ELSE name END WHERE id = ?").bind(sub, email, picture, name, id),
      ]);
      return ok(id);
    } catch (error) {
      if (isDeadInvitation(error)) return err({ kind: "dead_link" });
      // 同じ Google アカウントが、別の招待で同時に登録した。招待を減らさず、その人として入る
      if (/UNIQUE constraint failed: users\.google_sub/.test(String(error))) return holder();
      throw error;
    }
  },
});
