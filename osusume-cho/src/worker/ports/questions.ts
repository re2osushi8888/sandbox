import type { QuestionId, QuestionToken, UserId } from "../domain/ids";
import type { NewQuestion, Question } from "../domain/question";
import type { Timestamp } from "../domain/time";

/** 回答は「行きたい」の場所になるので、足すのは PlacesPort の addAnswer */
export interface QuestionsPort {
  /** 新しい順 */
  readonly list: (owner: UserId) => Promise<Question[]>;
  readonly find: (owner: UserId, id: QuestionId) => Promise<Question | null>;
  readonly add: (owner: UserId, question: NewQuestion) => Promise<void>;
  /** もう締め切ってあれば、最初の日時のまま */
  readonly close: (owner: UserId, id: QuestionId, now: Timestamp) => Promise<"closed" | "missing">;
  /** 締め切り・期限切れも返す。答えられるかは domain が決める */
  readonly findByToken: (token: QuestionToken) => Promise<Question | null>;
  /** 検索を1回使う。数えるのと増やすのは1文なので、同時に来ても SEARCH_LIMIT を超えない */
  readonly spendSearch: (id: QuestionId) => Promise<"spent" | "used_up">;
}
