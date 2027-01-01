import { Hono } from "hono";
import type { AppEnv } from "../http/env";
import { askingRoutes, ownerQuestionRoutes } from "../http/questions";
import { d1Places } from "../io/d1Places";
import { d1Questions } from "../io/d1Questions";
import { newId, newToken, now } from "../io/system";
import { answerQuestion, askQuestion, closeQuestion, openQuestion, receivingQuestion, searchForAnswer } from "../usecases/questions";
import type { SearchPlaces } from "../usecases/search";
import type { Outside } from "./outside";

/** 質問と回答 */
export function wireQuestions({ env, searchPlaces }: Outside & { readonly searchPlaces: SearchPlaces }) {
  const questions = d1Questions(env.DB);
  const places = d1Places(env.DB);

  return new Hono<AppEnv>()
    .route(
      "/api/owner/questions",
      ownerQuestionRoutes({
        list: questions.list,
        ask: askQuestion({ questions, newId, newToken, now }),
        close: closeQuestion({ questions, now }),
      }),
    )
    .route(
      "/api/q",
      askingRoutes({
        open: openQuestion({ questions, now }),
        search: searchForAnswer({ questions, searchPlaces, now }),
        receiving: receivingQuestion({ questions, now }),
        answer: answerQuestion({ places, newId, now }),
      }),
    );
}
