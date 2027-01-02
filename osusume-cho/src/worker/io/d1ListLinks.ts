import type { ListId, ListToken, UserId } from "../domain/ids";
import type { ListLink } from "../domain/listLink";
import type { Timestamp } from "../domain/time";
import type { ListLinksPort } from "../ports/listLinks";

interface Row {
  list_id: ListId;
  token: ListToken;
  created_at: Timestamp;
}
const SELECT = "SELECT k.list_id, k.token, k.created_at FROM list_links k JOIN lists l ON l.id = k.list_id WHERE l.user_id = ?";
const toLink = (row: Row): ListLink => ({ listId: row.list_id, token: row.token, createdAt: row.created_at });

export const d1ListLinks = (db: D1Database): ListLinksPort => ({
  list: async (owner) => {
    const { results } = await db.prepare(`${SELECT} ORDER BY k.created_at DESC, k.list_id DESC`).bind(owner).all<Row>();
    return results.map(toLink);
  },

  create: async (owner, listId, token, now) => {
    const [, found] = await db.batch<Row>([
      db
        .prepare("INSERT INTO list_links (list_id, token, created_at) SELECT id, ?, ? FROM lists WHERE id = ? AND user_id = ? ON CONFLICT (list_id) DO NOTHING")
        .bind(token, now, listId, owner),
      db.prepare(`${SELECT} AND l.id = ?`).bind(owner, listId),
    ]);
    const row = found!.results[0];
    return row ? toLink(row) : null;
  },

  remove: async (owner, listId) => {
    await db.prepare("DELETE FROM list_links WHERE list_id IN (SELECT id FROM lists WHERE id = ? AND user_id = ?)").bind(listId, owner).run();
  },

  linkOf: async (listId) => {
    const row = await db
      .prepare("SELECT l.user_id, k.token FROM list_links k JOIN lists l ON l.id = k.list_id WHERE k.list_id = ?")
      .bind(listId)
      .first<{ user_id: UserId; token: ListToken }>();
    return row && { owner: row.user_id, token: row.token };
  },

  targetOf: async (token) => {
    const row = await db
      // トークンで引く公開の入口。持ち主は、ここで分かる
      .prepare("SELECT l.user_id, l.id FROM list_links k JOIN lists l ON l.id = k.list_id WHERE k.token = ?")
      .bind(token)
      .first<{ user_id: UserId; id: ListId }>();
    return row && { owner: row.user_id, listId: row.id };
  },
});
