import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { SessionToken, type UserId } from "../domain/ids";
import { SESSION_LIFE } from "../domain/login";
import type { SessionsPort } from "../ports/login";
import type { Now } from "../ports/system";
import type { renewSession, startSession } from "../usecases/login";
import { privateCookie } from "./cookie";
import type { AppEnv } from "./env";
import { failed } from "./failure";

const cookie = privateCookie({ https: "__Host-osusume", http: "osusume_session", maxAge: SESSION_LIFE / 1000 });

/** このブラウザが持っているセッション。まだ生きているかは分からない */
export const deviceToken = (c: Context): SessionToken | null => {
  const value = cookie.read(c);
  return value === null ? null : SessionToken(value);
};
export const dropSession = cookie.drop;

/** ログインした状態にする。どのログイン方法も、最後にこれを呼ぶだけ */
export type Enter = (c: Context, userId: UserId) => Promise<void>;
export const enterWith =
  (start: ReturnType<typeof startSession>): Enter =>
  async (c, userId) => {
    const { token } = await start(userId, deviceToken(c));
    cookie.give(c, token);
  };

/** ログインしていなければ null。断らない（友達の画面は、ログインしていない人も見る） */
export const viewerWith =
  ({ find, now }: { find: SessionsPort["find"]; now: Now }) =>
  async (c: Context): Promise<UserId | null> => {
    const token = deviceToken(c);
    const session = token && (await find(token, now()));
    return session ? session.userId : null;
  };

/** ログインしている人だけ通し、userId を決める。自分用の API は、必ずこの userId で絞って読み書きする */
export const requireUserWith = ({ find, renew, now }: { find: SessionsPort["find"]; renew: ReturnType<typeof renewSession>; now: Now }) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const token = deviceToken(c);
    const session = token && (await find(token, now()));
    if (!session) return failed(c, { kind: "login_required" });
    c.set("userId", session.userId);
    await next();
    // ログアウトや退会で消えたセッションの Cookie は、もどさない
    if (await renew(session)) cookie.give(c, session.token);
  });
export type RequireUser = ReturnType<typeof requireUserWith>;
