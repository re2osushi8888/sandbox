import type { InvitationId, InvitationToken } from "../domain/ids";
import type { InviteName } from "../domain/invitation";
import { type DisplayName, LOCAL_BOOK } from "../domain/login";
import type { Timestamp } from "../domain/time";
import type { InvitationsPort } from "../ports/invitations";
import { tokenHash } from "./tokenHash";

/**
 * 登録に使える招待の条件。ここの1か所だけ。?1 トークンのハッシュ、?2 いま、?3 持ち主の id。
 * 持ち主の帳面を開く招待（user_id が NULL）は、持ち主にログインの方法が1つでもあれば使えない
 */
const LIVE = `i.token_hash = ?1 AND i.expires_at > ?2
  AND NOT EXISTS (SELECT 1 FROM invitation_uses WHERE invitation_id = i.id)
  AND (i.user_id IS NOT NULL
    OR NOT EXISTS (SELECT 1 FROM users o WHERE o.id = ?3 AND (o.google_sub IS NOT NULL OR EXISTS (SELECT 1 FROM passwords WHERE user_id = o.id))))`;

/** 招待を使う文。人を作る batch の先頭に置く。使えない招待なら文が失敗し、batch ごと取り消される */
export const spendInvitation = async (db: D1Database, token: InvitationToken, now: Timestamp): Promise<D1PreparedStatement> =>
  db.prepare(`INSERT INTO invitation_uses (invitation_id, used_at) VALUES ((SELECT i.id FROM invitations i WHERE ${LIVE}), ?2)`).bind(await tokenHash(token), now, LOCAL_BOOK);

/** spendInvitation の文が失敗したのか */
export const isDeadInvitation = (error: unknown): boolean => /constraint failed: invitation_uses\.invitation_id/.test(String(error));

interface InvitationRow {
  id: InvitationId;
  name: InviteName;
  created_at: Timestamp;
  expires_at: Timestamp;
  used_at: Timestamp | null;
}

export const d1Invitations = (db: D1Database): InvitationsPort => ({
  list: async (inviter) => {
    const { results } = await db
      .prepare(
        "SELECT i.id, i.name, i.created_at, i.expires_at, u.used_at FROM invitations i LEFT JOIN invitation_uses u ON u.invitation_id = i.id WHERE i.user_id = ? ORDER BY i.created_at DESC, i.id DESC",
      )
      .bind(inviter)
      .all<InvitationRow>();
    return results.map((row) => ({ id: row.id, name: row.name, createdAt: row.created_at, expiresAt: row.expires_at, usedAt: row.used_at }));
  },

  add: async (inviter, { id, name, createdAt, expiresAt }, token) => {
    await db
      .prepare("INSERT INTO invitations (id, user_id, name, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, inviter, name, await tokenHash(token), createdAt, expiresAt)
      .run();
  },

  cancel: async (inviter, id) => {
    const { meta } = await db
      .prepare("DELETE FROM invitations WHERE id = ? AND user_id = ? AND NOT EXISTS (SELECT 1 FROM invitation_uses WHERE invitation_id = invitations.id)")
      .bind(id, inviter)
      .run();
    return meta.changes > 0 ? "cancelled" : "missing";
  },

  findLive: async (token, now) => {
    const row = await db
      .prepare(`SELECT i.user_id IS NULL AS for_owner, COALESCE(u.name, '') AS from_name FROM invitations i LEFT JOIN users u ON u.id = i.user_id WHERE ${LIVE}`)
      .bind(await tokenHash(token), now, LOCAL_BOOK)
      .first<{ for_owner: number; from_name: DisplayName }>();
    return row && { opens: row.for_owner === 1 ? "owner_book" : "new_book", from: row.from_name };
  },
});
