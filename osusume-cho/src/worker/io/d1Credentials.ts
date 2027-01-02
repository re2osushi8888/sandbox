import type { UserId } from "../domain/ids";
import type { Credential, LoginId, PasswordHash } from "../domain/password";
import type { AttachOutcome, CredentialsPort, LoginAttemptsPort } from "../ports/password";
import { isDeadInvitation, spendInvitation } from "./d1Invitations";

interface CredentialRow {
  user_id: UserId;
  login_id: LoginId;
  hash: PasswordHash;
}
const toCredential = (row: CredentialRow): Credential => ({ userId: row.user_id, loginId: row.login_id, hash: row.hash });

/** 先に探しても、同時に来た登録とぶつかる。入れてみて、どの列が重なったかで見分ける */
async function outcomeOf(write: Promise<unknown>): Promise<AttachOutcome> {
  try {
    await write;
    return "registered";
  } catch (error) {
    const column = /UNIQUE constraint failed: passwords\.(\w+)/.exec(String(error))?.[1];
    if (column === "login_id") return "login_id_taken";
    if (column === "user_id") return "already_registered";
    throw error;
  }
}

export const d1Credentials = (db: D1Database): CredentialsPort => {
  const insert = ({ userId, loginId, hash }: Credential) => db.prepare("INSERT INTO passwords (user_id, login_id, hash) VALUES (?, ?, ?)").bind(userId, loginId, hash);

  return {
    findByLoginId: async (loginId) => {
      const row = await db.prepare("SELECT user_id, login_id, hash FROM passwords WHERE login_id = ?").bind(loginId).first<CredentialRow>();
      return row && toCredential(row);
    },
    findByUser: async (id) => {
      const row = await db.prepare("SELECT user_id, login_id, hash FROM passwords WHERE user_id = ?").bind(id).first<CredentialRow>();
      return row && toCredential(row);
    },
    register: async ({ invitation }, credential, now) => {
      const spend = invitation === null ? [] : [await spendInvitation(db, invitation, now)];
      const person = db.prepare("INSERT OR IGNORE INTO users (id, created_at) VALUES (?, ?)").bind(credential.userId, now);
      try {
        return await outcomeOf(db.batch([...spend, person, insert(credential)]));
      } catch (error) {
        if (isDeadInvitation(error)) return "dead_link";
        throw error;
      }
    },
    attach: (credential) => outcomeOf(insert(credential).run()),
    changeHash: async (id, hash) => {
      await db.prepare("UPDATE passwords SET hash = ? WHERE user_id = ?").bind(hash, id).run();
    },
  };
};

export const d1LoginAttempts = (db: D1Database): LoginAttemptsPort => ({
  // 足すのと読むのは1文なので、同時に来ても同じ数は返らない
  count: async (loginId, { since, now }) => {
    const [, counted] = await db.batch<{ count: number }>([
      db.prepare("DELETE FROM login_attempts WHERE since <= ?").bind(since),
      db.prepare("INSERT INTO login_attempts (login_id, count, since) VALUES (?, 1, ?) ON CONFLICT (login_id) DO UPDATE SET count = count + 1 RETURNING count").bind(loginId, now),
    ]);
    return counted!.results[0]!.count;
  },
  clear: async (loginId) => {
    await db.prepare("DELETE FROM login_attempts WHERE login_id = ?").bind(loginId).run();
  },
});
