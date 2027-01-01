import { Hono } from "hono";
import type { PublicQuestion, Question } from "../shared/types";
import { areaCandidates } from "../shared/region";
import { type AppEnv, badRequest, HttpError, notFound, readJson } from "./http";
import { INSERT_PLACE, listOwnerPlaces, placeValues } from "./places";
import { searchPlaces } from "./search";
import { checkCoordinates, nullable, nullableText, number, googleUrl, parseFields, text } from "./validate";

export const ANSWER_LIMIT = 20;
export const SEARCH_LIMIT = 60;
export const QUESTION_DAYS = 14;

interface QuestionRow {
  id: string;
  user_id: string;
  owner_name: string;
  body: string;
  token: string;
  created_at: string;
  expires_at: string;
  closed_at: string | null;
  answer_count: number;
}

const QUESTION_SQL = `
  SELECT q.id, q.user_id, u.name AS owner_name, q.body, q.token, q.created_at, q.expires_at, q.closed_at,
         (SELECT COUNT(*) FROM places WHERE question_id = q.id) AS answer_count
  FROM questions q JOIN users u ON u.id = q.user_id`;

/** 1人分の一覧。id を渡すとその1件だけ */
export async function listQuestions(db: D1Database, userId: string, id?: string): Promise<Question[]> {
  const statement = id
    ? db.prepare(`${QUESTION_SQL} WHERE q.user_id = ? AND q.id = ?`).bind(userId, id)
    : db.prepare(`${QUESTION_SQL} WHERE q.user_id = ? ORDER BY q.created_at DESC, q.id DESC`).bind(userId);
  const { results } = await statement.all<QuestionRow>();
  return results.map((row) => ({
    id: row.id,
    body: row.body,
    token: row.token,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    closedAt: row.closed_at,
    answerCount: row.answer_count,
  }));
}

/** 締め切っておらず、期限内の質問（回答がいっぱいかどうかは見ない） */
async function findOpen(db: D1Database, token: string): Promise<QuestionRow | null> {
  return db
    .prepare(`${QUESTION_SQL} WHERE q.token = ? AND q.closed_at IS NULL AND q.expires_at > ?`)
    .bind(token, new Date().toISOString())
    .first<QuestionRow>();
}

/** 回答できる質問。止めた・期限切れ・回答がいっぱい・無い、のどれも null（同じ 404 にするため） */
async function findAnswerable(db: D1Database, token: string): Promise<QuestionRow | null> {
  const question = await findOpen(db, token);
  return question && question.answer_count < ANSWER_LIMIT ? question : null;
}

export const asking = new Hono<AppEnv>();

asking.get("/:token", async (c) => {
  const question = await findAnswerable(c.env.DB, c.req.param("token"));
  if (!question) return notFound();
  return c.json<PublicQuestion>({ body: question.body, ownerName: question.owner_name });
});

asking.get("/:token/search", async (c) => {
  const question = await findAnswerable(c.env.DB, c.req.param("token"));
  if (!question) return notFound();

  // 数えて増やすのを1文にして、同時に呼ばれても上限を超えさせない
  const { meta } = await c.env.DB.prepare("UPDATE questions SET search_count = search_count + 1 WHERE id = ? AND search_count < ?")
    .bind(question.id, SEARCH_LIMIT)
    .run();
  if (meta.changes === 0) throw new HttpError(429, "この質問で検索できる回数の上限に達しました。地図を押してピンを置くか、店名だけで送ってください。");

  const candidates = await searchPlaces(c.req.query("q") ?? "", c.env, c.get("fetcher"));
  return c.json({ candidates });
});

const CANDIDATE_FIELDS = {
  name: text("店名", 100),
  lat: number("緯度", -90, 90),
  lon: number("経度", -180, 180),
  area: nullableText("エリア", 100),
  address: nullableText("住所", 300),
  googleUrl,
};

const ANSWER_FIELDS = {
  friendName: text("お名前", 40, { min: 1 }),
  comment: text("理由", 2000),
  name: text("店名", 100, { min: 1 }),
  place: nullable((value) => parseFields(value, CANDIDATE_FIELDS, "場所")),
};

asking.post("/:token/answers", async (c) => {
  const question = await findOpen(c.env.DB, c.req.param("token"));
  if (!question) return notFound();

  const answer = parseFields(await readJson(c), ANSWER_FIELDS);
  if (!answer.friendName) throw badRequest("お名前を入力してください");
  if (!answer.name) throw badRequest("店名を入力してください");
  const place = answer.place ?? null;
  if (place) {
    if (place.lat === undefined || place.lon === undefined) throw badRequest("場所の緯度と経度を送ってください");
    checkCoordinates(place);
  }

  // エリアは、質問した人の場所で使っている呼び名にそろえる
  const spot = place && { lat: place.lat!, lon: place.lon!, area: place.area ?? null, address: place.address ?? null };
  const area = spot && (areaCandidates(spot, await listOwnerPlaces(c.env.DB, question.user_id))[0] ?? null);

  // 件数を数えて入れるのを1文にする。同時に何件来ても、回答は ANSWER_LIMIT 件まで
  const { meta } = await c.env.DB.prepare(`${INSERT_PLACE} WHERE (SELECT COUNT(*) FROM places WHERE question_id = ?) < ?`)
    .bind(
      ...placeValues({
        id: crypto.randomUUID(),
        userId: question.user_id,
        status: "want",
        name: answer.name,
        note: "",
        lat: place?.lat ?? null,
        lon: place?.lon ?? null,
        area,
        address: place?.address ?? null,
        googleUrl: place?.googleUrl ?? null,
        reason: answer.comment ?? "",
        sourceName: answer.friendName,
        visitedMonth: null,
        questionId: question.id,
        wentAt: null,
      }),
      question.id,
      ANSWER_LIMIT,
    )
    .run();
  if (meta.changes === 0) throw new HttpError(409, "この質問はもう回答がいっぱいです");
  // 友達には何が保存されたかを返さない
  return c.json({ ok: true }, 201);
});
