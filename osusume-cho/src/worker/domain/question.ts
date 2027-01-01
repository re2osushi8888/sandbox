import { PlaceId, QuestionId, QuestionToken, UserId } from "./ids";
import { type Address, type Area, type FriendName, type GoogleLink, NO_NOTE, type PlaceName, type Position, type Reason, type Want } from "./place";
import { DAY, shift, Timestamp } from "./time";
import { type ParsedBy, text } from "./values";

export const ANSWER_LIMIT = 20;
export const SEARCH_LIMIT = 60;
const QUESTION_DAYS = 14;

export const questionBody = text("質問", 200, { min: 1 });
export type QuestionBody = ParsedBy<typeof questionBody>;

/** 保存してある質問。いま答えられるかは時刻と件数で変わるので、読んだあとで下のどれかに決める */
export interface Question {
  readonly id: QuestionId;
  readonly owner: UserId;
  readonly ownerName: string;
  readonly body: QuestionBody;
  readonly token: QuestionToken;
  readonly createdAt: Timestamp;
  readonly expiresAt: Timestamp;
  readonly closedAt: Timestamp | null;
  readonly answerCount: number;
}
export type NewQuestion = Pick<Question, "id" | "body" | "token" | "createdAt" | "expiresAt">;

export type OpenQuestion = Question & { readonly state: "open" };
/** リンクは生きているが、回答がいっぱい */
export type FullQuestion = Question & { readonly state: "full" };
export type ClosedQuestion = Question & { readonly state: "closed" };
export type ExpiredQuestion = Question & { readonly state: "expired" };
export type JudgedQuestion = OpenQuestion | FullQuestion | ClosedQuestion | ExpiredQuestion;

export const newQuestion = (id: QuestionId, body: QuestionBody, token: QuestionToken, now: Timestamp): NewQuestion => ({
  id,
  body,
  token,
  createdAt: now,
  expiresAt: shift(now, QUESTION_DAYS * DAY),
});

/** 締め切り、期限切れ、いっぱい、の順に見る。期限ちょうどは、もう切れている */
export function judge(question: Question, now: Timestamp): JudgedQuestion {
  if (question.closedAt !== null) return { ...question, state: "closed" };
  if (question.expiresAt <= now) return { ...question, state: "expired" };
  return { ...question, state: question.answerCount >= ANSWER_LIMIT ? "full" : "open" };
}

/** 友達の回答。店が見つからなければ、場所なしで店名だけ */
export interface Answer {
  readonly friendName: FriendName;
  readonly comment: Reason;
  readonly name: PlaceName;
  readonly spot: {
    readonly position: Position;
    readonly area: Area | null;
    readonly address: Address | null;
    readonly googleUrl: GoogleLink | null;
  } | null;
}

/** 回答は、質問した人の「行きたい」になる。自分だけに見え、一言は空のまま。友達の言葉は理由に入る */
export const wantFrom = ({ friendName, comment, name, spot }: Answer, id: PlaceId, now: Timestamp): Want => ({
  id,
  status: "want",
  visibility: "private",
  name,
  note: NO_NOTE,
  reason: comment,
  position: spot?.position ?? null,
  area: spot?.area ?? null,
  address: spot?.address ?? null,
  googleUrl: spot?.googleUrl ?? null,
  sourceName: friendName,
  visitedMonth: null,
  tags: { genre: [], scene: [] },
  photoIds: [],
  createdAt: now,
});

if (import.meta.vitest) {
  const { expect, it } = import.meta.vitest;
  const at = (iso: string) => Timestamp(new Date(iso));
  const created = newQuestion(QuestionId("q"), "ランチ" as QuestionBody, QuestionToken("t"), at("2026-10-01T00:00:00Z"));
  const question: Question = { ...created, owner: UserId("me"), ownerName: "", closedAt: null, answerCount: 0 };

  it("lasts 14 days, and is expired exactly at the deadline", () => {
    expect(created.expiresAt).toBe("2026-10-15T00:00:00.000Z");
    expect(judge(question, at("2026-10-14T23:59:59.999Z")).state).toBe("open");
    expect(judge(question, at("2026-10-15T00:00:00Z")).state).toBe("expired");
  });

  it("is full at 20 answers, but closing and expiry come first", () => {
    const now = at("2026-10-02T00:00:00Z");
    expect(judge({ ...question, answerCount: 19 }, now).state).toBe("open");
    expect(judge({ ...question, answerCount: 20 }, now).state).toBe("full");
    expect(judge({ ...question, answerCount: 20, closedAt: now }, now).state).toBe("closed");
    expect(judge({ ...question, answerCount: 20 }, at("2027-01-01T00:00:00Z")).state).toBe("expired");
  });
}
