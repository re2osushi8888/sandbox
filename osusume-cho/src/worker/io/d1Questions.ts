import { type Question, SEARCH_LIMIT } from "../domain/question";
import type { QuestionsPort } from "../ports/questions";

// 行の値は、入れるときに domain の型を通しているので、読むときは形だけを変える
interface QuestionRow {
  id: Question["id"];
  user_id: Question["owner"];
  owner_name: string;
  body: Question["body"];
  token: Question["token"];
  created_at: Question["createdAt"];
  expires_at: Question["expiresAt"];
  closed_at: Question["closedAt"];
  answer_count: number;
}

const SELECT = `
  SELECT q.id, q.user_id, u.name AS owner_name, q.body, q.token, q.created_at, q.expires_at, q.closed_at,
         (SELECT COUNT(*) FROM places WHERE question_id = q.id) AS answer_count
  FROM questions q JOIN users u ON u.id = q.user_id`;

const toQuestion = (row: QuestionRow): Question => ({
  id: row.id,
  owner: row.user_id,
  ownerName: row.owner_name,
  body: row.body,
  token: row.token,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  closedAt: row.closed_at,
  answerCount: row.answer_count,
});

export const d1Questions = (db: D1Database): QuestionsPort => ({
  list: async (owner) => {
    const { results } = await db.prepare(`${SELECT} WHERE q.user_id = ? ORDER BY q.created_at DESC, q.id DESC`).bind(owner).all<QuestionRow>();
    return results.map(toQuestion);
  },

  find: async (owner, id) => {
    const row = await db.prepare(`${SELECT} WHERE q.user_id = ? AND q.id = ?`).bind(owner, id).first<QuestionRow>();
    return row && toQuestion(row);
  },

  add: async (owner, { id, body, token, createdAt, expiresAt }) => {
    await db.prepare("INSERT INTO questions (id, user_id, body, token, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, owner, body, token, createdAt, expiresAt).run();
  },

  close: async (owner, id, now) => {
    const { meta } = await db.prepare("UPDATE questions SET closed_at = COALESCE(closed_at, ?) WHERE id = ? AND user_id = ?").bind(now, id, owner).run();
    return meta.changes > 0 ? "closed" : "missing";
  },

  findByToken: async (token) => {
    const row = await db.prepare(`${SELECT} WHERE q.token = ?`).bind(token).first<QuestionRow>();
    return row && toQuestion(row);
  },

  spendSearch: async (id) => {
    const { meta } = await db
      // oxlint-disable-next-line osusume/sql-needs-user-id -- ログインしていない友達の検索。id は、トークンで引いた質問のもの
      .prepare("UPDATE questions SET search_count = search_count + 1 WHERE id = ? AND search_count < ?")
      .bind(id, SEARCH_LIMIT)
      .run();
    return meta.changes > 0 ? "spent" : "used_up";
  },
});
