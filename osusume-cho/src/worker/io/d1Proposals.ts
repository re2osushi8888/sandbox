import type { AiListEntry, ListAddition, ProposalsPort } from "../ports/proposals";
import { CLEAR_AI_MARK } from "./d1Places";
import { VISIBLE_TO_FRIENDS } from "./d1SharedBook";

// AI がリストに入れたものは、入れた時点で友達に見えるなら、list_places でなく list_proposals に置く。
// 見えるのは、リストのリンクを出しているときと、友達に見える場所で、生きた友達リンクがあるとき
const SEEN_BY_FRIENDS = `(EXISTS (SELECT 1 FROM list_links k WHERE k.list_id = l.id)
  OR (${VISIBLE_TO_FRIENDS} AND EXISTS (SELECT 1 FROM friends f WHERE f.user_id = l.user_id AND f.revoked_at IS NULL)))`;

/** 自分のリストと、自分の場所の組。?1 は持ち主、?2 はリスト、?3 は場所の id の JSON */
const MINE = `FROM json_each(?3) j
  JOIN lists l ON l.id = ?2 AND l.user_id = ?1
  JOIN places p ON p.id = j.value AND p.user_id = l.user_id`;
const NOT_IN = "NOT EXISTS (SELECT 1 FROM list_places x WHERE x.list_id = l.id AND x.place_id = p.id)";

export const d1Proposals = (db: D1Database): ProposalsPort => ({
  add: async (owner, listId, placeIds, by, now) => {
    const ids = JSON.stringify(placeIds);
    const bind = (sql: string, ...more: unknown[]) => db.prepare(sql).bind(owner, listId, ids, ...more);
    const state = `SELECT p.id, EXISTS (SELECT 1 FROM list_places x WHERE x.list_id = l.id AND x.place_id = p.id) AS inside,
        EXISTS (SELECT 1 FROM list_proposals y WHERE y.list_id = l.id AND y.place_id = p.id) AS waiting ${MINE}`;
    const [list, before, , , after] = await db.batch([
      db.prepare("SELECT 1 FROM lists WHERE id = ? AND user_id = ?").bind(listId, owner),
      bind(state),
      bind(
        `INSERT OR IGNORE INTO list_places (list_id, place_id, position, ai_name)
         SELECT l.id, p.id, (SELECT COALESCE(MAX(position) + 1, 0) FROM list_places WHERE list_id = l.id) + j.key, ?4 ${MINE}
         WHERE NOT ${SEEN_BY_FRIENDS}`,
        by,
      ),
      bind(
        `INSERT OR IGNORE INTO list_proposals (list_id, place_id, ai_name, created_at)
         SELECT l.id, p.id, ?4, ?5 ${MINE} WHERE ${SEEN_BY_FRIENDS} AND ${NOT_IN}`,
        by,
        now,
      ),
      bind(state),
    ]);
    if (!list!.results.length) return null;
    type State = { id: string; inside: number; waiting: number };
    const of = (rows: unknown[]) => new Map((rows as State[]).map((row) => [row.id, row]));
    const [was, is] = [of(before!.results), of(after!.results)];
    return placeIds.map((id): ListAddition => {
      if (was.get(id)?.inside) return "already";
      const row = is.get(id);
      if (!row) return "missing";
      return row.inside ? "added" : "waiting";
    });
  },

  list: async (owner) => {
    const entries = (table: string, order: string, and = "TRUE") =>
      db
        .prepare(`SELECT t.list_id AS listId, t.place_id AS placeId, t.ai_name AS "by" FROM ${table} t JOIN lists l ON l.id = t.list_id JOIN places p ON p.id = t.place_id WHERE l.user_id = ? AND t.ai_name IS NOT NULL AND ${and} ORDER BY t.list_id, ${order}`)
        .bind(owner);
    // 持ち主が自分で入れたあとの提案は、もう聞かない
    const [waiting, added] = await db.batch<AiListEntry>([entries("list_proposals", "t.created_at, t.rowid", "NOT EXISTS (SELECT 1 FROM list_places x WHERE x.list_id = t.list_id AND x.place_id = t.place_id)"), entries("list_places", "t.position, p.id")]);
    return { waiting: waiting!.results, added: added!.results };
  },

  accept: async (owner, listId, placeId) => {
    const mine = "EXISTS (SELECT 1 FROM lists WHERE id = ?2 AND user_id = ?1)";
    const proposal = "FROM list_proposals WHERE list_id = ?2 AND place_id = ?3";
    const [, removed] = await db.batch([
      db
        .prepare(
          `INSERT OR IGNORE INTO list_places (list_id, place_id, position)
           SELECT list_id, place_id, (SELECT COALESCE(MAX(position) + 1, 0) FROM list_places WHERE list_id = ?2) ${proposal} AND ${mine}`,
        )
        .bind(owner, listId, placeId),
      db.prepare(`DELETE ${proposal} AND ${mine}`).bind(owner, listId, placeId),
      db.prepare(`${CLEAR_AI_MARK} id = ?3 AND user_id = ?1 AND EXISTS (SELECT 1 FROM list_places WHERE list_id = ?2 AND place_id = ?3)`).bind(owner, listId, placeId),
    ]);
    return removed!.meta.changes > 0 ? "accepted" : "missing";
  },

  reject: async (owner, listId, placeId) => {
    const { meta } = await db
      .prepare("DELETE FROM list_proposals WHERE list_id = ?2 AND place_id = ?3 AND EXISTS (SELECT 1 FROM lists WHERE id = ?2 AND user_id = ?1)")
      .bind(owner, listId, placeId)
      .run();
    return meta.changes > 0 ? "rejected" : "missing";
  },
});
