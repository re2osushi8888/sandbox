import { describe, expect, it } from "vitest";
import { QuestionId, QuestionToken, UserId } from "../domain/ids";
import { friendName, NO_REASON, type Place, placeName, type Want } from "../domain/place";
import type { Answer, Question, QuestionBody } from "../domain/question";
import type { Result } from "../domain/result";
import { Timestamp } from "../domain/time";
import type { PlacesPort } from "../ports/places";
import type { QuestionsPort } from "../ports/questions";
import { answerQuestion, openQuestion, receivingQuestion, searchForAnswer } from "./questions";

const valid = <T>(parsed: Result<T, unknown>): T => {
  if (!parsed.ok) throw new Error("テストの値が決まりに合わない");
  return parsed.value;
};
const at = (iso: string) => Timestamp(new Date(iso));
const now = () => at("2026-10-02T00:00:00Z");
const TOKEN = QuestionToken("t");

const question: Question = {
  id: QuestionId("q"),
  owner: UserId("asker"),
  ownerName: "あき",
  body: "ランチ" as QuestionBody,
  token: TOKEN,
  createdAt: at("2026-10-01T00:00:00Z"),
  expiresAt: at("2026-10-15T00:00:00Z"),
  closedAt: null,
  answerCount: 0,
};

/** searches は、あと何回検索できるか */
function memory(saved: Question | null, searches = 1) {
  let left = searches;
  const questions: Pick<QuestionsPort, "findByToken" | "spendSearch"> = {
    findByToken: async (token) => (saved?.token === token ? saved : null),
    spendSearch: async () => (left > 0 ? (left--, "spent") : "used_up"),
  };
  return { questions, now, left: () => left };
}

const dead = { ok: false, error: { kind: "dead_link" } };

describe("教えてリンク", () => {
  it.each<[string, Question | null]>([
    ["unknown", null],
    ["closed", { ...question, closedAt: now() }],
    ["expired", { ...question, expiresAt: now() }],
  ])("gives the same answer for a %s link, and spends no search", async (_, saved) => {
    const io = memory(saved);
    const searchPlaces = async () => ({ ok: true as const, value: [] });
    expect(await openQuestion(io)(TOKEN)).toEqual(dead);
    expect(await receivingQuestion(io)(TOKEN)).toEqual(dead);
    expect(await searchForAnswer({ ...io, searchPlaces })(TOKEN, "渋谷")).toEqual(dead);
    expect(io.left()).toBe(1);
  });

  it("hides a full question from reading and searching, but still receives an answer to refuse it", async () => {
    const io = memory({ ...question, answerCount: 20 });
    expect(await openQuestion(io)(TOKEN)).toEqual(dead);
    expect(await receivingQuestion(io)(TOKEN)).toMatchObject({ ok: true, value: { state: "full" } });
  });

  it("does not search once the searches are used up", async () => {
    let searched = 0;
    const search = searchForAnswer({ ...memory(question), searchPlaces: async () => (searched++, { ok: true, value: [] }) });
    expect(await search(TOKEN, "a")).toEqual({ ok: true, value: [] });
    expect(await search(TOKEN, "b")).toEqual({ ok: false, error: { kind: "searches_used_up" } });
    expect(searched).toBe(1);
  });
});

describe("回答", () => {
  const answer: Answer = { friendName: valid(friendName("ミキ")), comment: NO_REASON, name: valid(placeName("カレー屋")), spot: null };

  function places(outcome: "added" | "full") {
    const added: { owner: UserId; place: Want }[] = [];
    const port: Pick<PlacesPort, "list" | "addAnswer"> = {
      list: async (): Promise<Place[]> => [],
      addAnswer: async ({ owner }, place) => (added.push({ owner, place }), outcome),
    };
    return { added, answer: answerQuestion({ places: port, newId: () => "p1", now }) };
  }
  const open = { ...question, state: "open" } as const;

  it("becomes the asker's private want", async () => {
    const io = places("added");
    expect(await io.answer(open, answer)).toEqual({ ok: true, value: null });
    expect(io.added).toMatchObject([{ owner: "asker", place: { status: "want", visibility: "private", name: "カレー屋", note: "", sourceName: "ミキ", position: null } }]);
  });

  it("is refused when the question filled up in the meantime", async () => {
    expect(await places("full").answer(open, answer)).toEqual({ ok: false, error: { kind: "answers_full" } });
  });
});
