import { areaCandidates } from "../../shared/region";
import type { PlaceCandidate } from "../../shared/types";
import { type AnswersFull, type DeadLink, found, type NotFound, type SearchError, type SearchesUsedUp } from "../domain/errors";
import { PlaceId, QuestionId, QuestionToken, type UserId } from "../domain/ids";
import type { Area, Place } from "../domain/place";
import { type Answer, type FullQuestion, judge, newQuestion, type OpenQuestion, type Question, type QuestionBody, wantFrom } from "../domain/question";
import { err, ok, type Result } from "../domain/result";
import type { PlacesPort } from "../ports/places";
import type { QuestionsPort } from "../ports/questions";
import type { NewId, NewToken, Now } from "../ports/system";
import type { SearchPlaces } from "./search";

// ---- 質問した人 ----

export const askQuestion =
  ({ questions, newId, newToken, now }: { questions: Pick<QuestionsPort, "add" | "find">; newId: NewId; newToken: NewToken; now: Now }) =>
  async (owner: UserId, body: QuestionBody): Promise<Result<Question, NotFound<"question">>> => {
    const question = newQuestion(QuestionId(newId()), body, QuestionToken(newToken()), now());
    await questions.add(owner, question);
    return found("question", await questions.find(owner, question.id));
  };

export const closeQuestion =
  ({ questions, now }: { questions: Pick<QuestionsPort, "close" | "find">; now: Now }) =>
  async (owner: UserId, id: QuestionId): Promise<Result<Question, NotFound<"question">>> => {
    if ((await questions.close(owner, id, now())) === "missing") return err({ kind: "not_found", what: "question" });
    return found("question", await questions.find(owner, id));
  };

// ---- 答える友達。使えないリンクは、理由を分けずに同じ dead_link ----

/** 締め切り前で期限内の質問。回答を送る口は、いっぱいでもここは通し、入れるときに断る */
export const receivingQuestion =
  ({ questions, now }: { questions: Pick<QuestionsPort, "findByToken">; now: Now }) =>
  async (token: QuestionToken): Promise<Result<OpenQuestion | FullQuestion, DeadLink>> => {
    const question = await questions.findByToken(token);
    const judged = question && judge(question, now());
    return judged?.state === "open" || judged?.state === "full" ? ok(judged) : err({ kind: "dead_link" });
  };

/** 読んだり検索したりできる質問。いっぱいなら、無いのと同じ */
export const openQuestion = (io: { questions: Pick<QuestionsPort, "findByToken">; now: Now }) => {
  const receiving = receivingQuestion(io);
  return async (token: QuestionToken): Promise<Result<OpenQuestion, DeadLink>> => {
    const question = await receiving(token);
    return question.ok && question.value.state === "open" ? ok(question.value) : err({ kind: "dead_link" });
  };
};

export const searchForAnswer = ({ questions, searchPlaces, now }: { questions: Pick<QuestionsPort, "findByToken" | "spendSearch">; searchPlaces: SearchPlaces; now: Now }) => {
  const open = openQuestion({ questions, now });
  return async (token: QuestionToken, query: string): Promise<Result<PlaceCandidate[], DeadLink | SearchesUsedUp | SearchError>> => {
    const question = await open(token);
    if (!question.ok) return question;
    if ((await questions.spendSearch(question.value.id)) === "used_up") return err({ kind: "searches_used_up" });
    return searchPlaces(query);
  };
};

export const answerQuestion =
  ({ places, newId, now }: { places: Pick<PlacesPort, "list" | "addAnswer">; newId: NewId; now: Now }) =>
  async (question: OpenQuestion | FullQuestion, answer: Answer): Promise<Result<null, AnswersFull>> => {
    const spot = answer.spot && { ...answer.spot, area: areaAmong(answer.spot, await places.list(question.owner)) };
    const outcome = await places.addAnswer(question, wantFrom({ ...answer, spot }, PlaceId(newId()), now()));
    return outcome === "full" ? err({ kind: "answers_full" }) : ok(null);
  };

/** エリアは、質問した人の場所で使っている呼び名にそろえる */
function areaAmong({ position, area, address }: NonNullable<Answer["spot"]>, known: readonly Place[]): Area | null {
  const spotOf = (at: { position: Place["position"]; area: Area | null; address: string | null }) => ({
    lat: at.position?.lat ?? null,
    lon: at.position?.lon ?? null,
    area: at.area,
    address: at.address,
  });
  // 候補は、保存してある呼び名か、住所から切り出した地名
  return (areaCandidates(spotOf({ position, area, address }), known.map(spotOf))[0] ?? null) as Area | null;
}
