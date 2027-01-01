import { Hono } from "hono";
import type { PublicQuestion, Question as QuestionJson, QuestionsResponse } from "../../shared/types";
import type { InputError } from "../domain/errors";
import { QuestionId, QuestionToken } from "../domain/ids";
import { address, area, friendName, googleLink, latitude, longitude, NO_REASON, placeName, reason } from "../domain/place";
import { type Answer, type Question, questionBody } from "../domain/question";
import { err, ok } from "../domain/result";
import { nullable, oneOf, type Parser, text } from "../domain/values";
import type { QuestionsPort } from "../ports/questions";
import type { answerQuestion, askQuestion, closeQuestion, openQuestion, receivingQuestion, searchForAnswer } from "../usecases/questions";
import { fieldsOf, onlyField, readBody } from "./body";
import type { AppEnv } from "./env";
import { failed } from "./failure";

// 持ち主と持ち主の名前は、自分向けの JSON にも入れない
const toQuestionJson = ({ id, body, token, createdAt, expiresAt, closedAt, answerCount }: Question): QuestionJson => ({
  id,
  body,
  token,
  createdAt,
  expiresAt,
  closedAt,
  answerCount,
});

const parseNewQuestion = onlyField("body", questionBody, { kind: "empty", label: "質問" });
/** できる操作は締め切りだけ */
const parseClose = onlyField("action", oneOf("操作", ["close"]), { kind: "unspecified", label: "操作" });

// 友達が書ける項目はこれだけ。公開範囲・状態・一言は、知らない項目として断る
const answerFields = fieldsOf({
  friendName,
  comment: reason,
  name: placeName,
  place: nullable(
    fieldsOf({ name: text("店名", 100), lat: latitude, lon: longitude, area, address, googleUrl: googleLink }, "場所"),
  ),
});
const parseAnswer: Parser<Answer, InputError> = (input) => {
  const fields = answerFields(input);
  if (!fields.ok) return fields;
  const { friendName, comment = NO_REASON, name, place = null } = fields.value;
  if (!friendName) return err({ kind: "empty", label: "お名前" });
  if (!name) return err({ kind: "empty", label: "店名" });
  if (!place) return ok({ friendName, comment, name, spot: null });
  const { lat, lon, area = null, address = null, googleUrl = null } = place;
  if (lat === undefined || lon === undefined) return err({ kind: "position_required" });
  return ok({ friendName, comment, name, spot: { position: { lat, lon }, area, address, googleUrl } });
};

/** /api/owner/questions */
export function ownerQuestionRoutes({ list, ask, close }: {
  list: QuestionsPort["list"];
  ask: ReturnType<typeof askQuestion>;
  close: ReturnType<typeof closeQuestion>;
}) {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    const questions = await list(c.get("userId"));
    return c.json<QuestionsResponse>({ questions: questions.map(toQuestionJson) });
  });

  app.post("/", async (c) => {
    const body = await readBody(c, parseNewQuestion);
    if (!body.ok) return failed(c, body.error);
    const asked = await ask(c.get("userId"), body.value);
    return asked.ok ? c.json(toQuestionJson(asked.value), 201) : failed(c, asked.error);
  });

  app.patch("/:id", async (c) => {
    const input = await readBody(c, parseClose);
    if (!input.ok) return failed(c, input.error);
    const closed = await close(c.get("userId"), QuestionId(c.req.param("id")));
    return closed.ok ? c.json(toQuestionJson(closed.value)) : failed(c, closed.error);
  });

  return app;
}

/** /api/q。ログインしていない友達が使う */
export function askingRoutes({ open, search, receiving, answer }: {
  open: ReturnType<typeof openQuestion>;
  search: ReturnType<typeof searchForAnswer>;
  receiving: ReturnType<typeof receivingQuestion>;
  answer: ReturnType<typeof answerQuestion>;
}) {
  const app = new Hono<AppEnv>();

  app.get("/:token", async (c) => {
    const question = await open(QuestionToken(c.req.param("token")));
    if (!question.ok) return failed(c, question.error);
    return c.json<PublicQuestion>({ body: question.value.body, ownerName: question.value.ownerName });
  });

  app.get("/:token/search", async (c) => {
    const found = await search(QuestionToken(c.req.param("token")), c.req.query("q") ?? "");
    return found.ok ? c.json({ candidates: found.value }) : failed(c, found.error);
  });

  app.post("/:token/answers", async (c) => {
    // 使えないリンクには、本文を読まずに答える
    const question = await receiving(QuestionToken(c.req.param("token")));
    if (!question.ok) return failed(c, question.error);
    const input = await readBody(c, parseAnswer);
    if (!input.ok) return failed(c, input.error);
    const added = await answer(question.value, input.value);
    // 友達には何が保存されたかを返さない
    return added.ok ? c.json({ ok: true }, 201) : failed(c, added.error);
  });

  return app;
}
