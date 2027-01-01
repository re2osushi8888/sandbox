import type { Account } from "../domain/login";
import type { AccountsPort } from "../ports/login";
import { PHOTO_COLUMNS, type PhotoRow, toStoredPhoto } from "./photoRow";

export const d1Accounts = (db: D1Database): AccountsPort => ({
  find: async (id) => {
    const row = await db
      .prepare("SELECT u.id, u.name, u.email, u.picture, u.google_sub IS NOT NULL AS linked, p.login_id AS loginId FROM users u LEFT JOIN passwords p ON p.user_id = u.id WHERE u.id = ?")
      .bind(id)
      .first<Omit<Account, "linked"> & { linked: number }>();
    return row && { ...row, linked: row.linked === 1 };
  },

  rename: async (id, name) => {
    await db.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name, id).run();
  },

  photosOf: async (id) => {
    const { results } = await db.prepare(`SELECT ${PHOTO_COLUMNS} FROM photos ph JOIN places p ON p.id = ph.place_id WHERE p.user_id = ?`).bind(id).all<PhotoRow>();
    return results.map(toStoredPhoto);
  },

  // その人の行は、どの表も ON DELETE CASCADE で一緒に消える
  remove: async (id) => {
    await db.prepare("DELETE FROM users WHERE id = ?").bind(id).run();
  },

  hasLogin: async (id) =>
    (await db.prepare("SELECT 1 FROM users WHERE id = ?1 AND (google_sub IS NOT NULL OR EXISTS (SELECT 1 FROM passwords WHERE user_id = ?1))").bind(id).first()) !== null,
});
