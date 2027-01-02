import { Hono } from "hono";
import { signupOpen, type Stage } from "../domain/login";
import { accountRoutes } from "../http/account";
import type { AppEnv } from "../http/env";
import { canReturnTo, googleRoutes } from "../http/google";
import { isLocal, testLoginOpen } from "../http/guard";
import { invitationRoutes, joinRoutes } from "../http/invitations";
import { loginRoutes } from "../http/login";
import { passwordRoutes } from "../http/password";
import { testLoginRoutes } from "../http/testLogin";
import { enterWith, requireUserWith } from "../http/session";
import { d1Accounts } from "../io/d1Accounts";
import { d1Credentials, d1LoginAttempts } from "../io/d1Credentials";
import { d1GoogleAccounts } from "../io/d1GoogleAccounts";
import { d1Invitations } from "../io/d1Invitations";
import { d1Sessions } from "../io/d1Sessions";
import { d1TestUsers } from "../io/d1TestUsers";
import { googleSignIn } from "../io/googleSignIn";
import { pbkdf2Passwords as passwords } from "../io/pbkdf2Passwords";
import { r2PhotoStorage } from "../io/r2PhotoStorage";
import { newId, newToken, now } from "../io/system";
import { userOfGoogle } from "../usecases/google";
import { admit, cancelInvitation, issueInvitation } from "../usecases/invitations";
import { claimableBook, removeAccount, renewSession, startSession } from "../usecases/login";
import { changePassword, checkLogin, signUp } from "../usecases/password";
import type { Outside } from "./outside";

/**
 * ログインと設定。requireUser は index.ts が自分用の API 全部に付ける。
 * ログインの方法を足す・外すときは、その方法のファイルと、ここだけを変える（ほかの API は userId しか見ない）
 */
export function wireLogin({ env, fetcher }: Outside) {
  // 決まった値でない APP_ENV は index.ts が先に断る。ここでも、登録できない側に倒す
  const stage: Stage = isLocal(env) ? "local" : "production";
  const accounts = d1Accounts(env.DB);
  const sessions = d1Sessions(env.DB);
  const claimable = claimableBook({ accounts, stage });
  // 人を新しく作ってよいか。どのログイン方法にも、これを渡す
  const invitations = d1Invitations(env.DB);
  const admitted = admit({ invitations, stage, now });
  const requireUser = requireUserWith({ find: sessions.find, renew: renewSession({ sessions, now }), now });
  const enter = enterWith(startSession({ sessions, newToken, now }));

  // ID とパスワード
  const credentials = d1Credentials(env.DB);
  const attempts = d1LoginAttempts(env.DB);
  const password = passwordRoutes({
    signupOpen: signupOpen(stage),
    register: signUp({ credentials, passwords, admit: admitted, claimable, newId, now }),
    check: checkLogin({ credentials, attempts, passwords, now }),
    change: changePassword({ credentials, attempts, passwords, sessions, now }),
    enter,
    requireUser,
  });

  // Google（設定が無ければ使わない）
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = env;
  const google = clientId && clientSecret ? googleSignIn({ clientId, clientSecret, fetcher, now }) : null;
  const userOf = userOfGoogle({ googleAccounts: d1GoogleAccounts(env.DB), sessions, claimable, admit: admitted, newId, now });

  const routes = new Hono<AppEnv>();
  // テスト用のログイン。ビルドでは import.meta.env.DEV が false になり、経路も見本の写真も worker に入らない
  if (import.meta.env.DEV && testLoginOpen(env)) routes.route("/api/auth/test", testLoginRoutes({ ensure: d1TestUsers(env.DB, env.PHOTOS).ensure, enter }));

  return {
    requireUser,
    routes: routes
      .route("/api/auth", loginRoutes({ signupOpen: signupOpen(stage), claimable, googleReady: (url) => google !== null && canReturnTo(url), testLogin: import.meta.env.DEV && testLoginOpen(env), end: sessions.end }))
      .route("/api/auth/password", password)
      .route("/api/auth/google", googleRoutes({ google, userOf, enter, newToken }))
      .route("/api/join", joinRoutes({ findLive: invitations.findLive, findSession: sessions.find, now }))
      .route("/api/owner/invitations", invitationRoutes({ list: invitations.list, issue: issueInvitation({ invitations, newId, newToken, now }), cancel: cancelInvitation({ invitations }) }))
      .route("/api/owner/me", accountRoutes({ find: accounts.find, rename: accounts.rename, remove: removeAccount({ accounts, sessions, photoStorage: r2PhotoStorage(env.PHOTOS) }) })),
  };
}
