import { Hono } from "hono";
import { signupOpen, type Stage } from "../domain/login";
import { accountRoutes } from "../http/account";
import type { AppEnv } from "../http/env";
import { canReturnTo, googleRoutes } from "../http/google";
import { isLocal } from "../http/guard";
import { loginRoutes } from "../http/login";
import { passwordRoutes } from "../http/password";
import { enterWith, requireUserWith } from "../http/session";
import { d1Accounts } from "../io/d1Accounts";
import { d1Credentials, d1LoginAttempts } from "../io/d1Credentials";
import { d1GoogleAccounts } from "../io/d1GoogleAccounts";
import { d1Sessions } from "../io/d1Sessions";
import { googleSignIn } from "../io/googleSignIn";
import { pbkdf2Passwords as passwords } from "../io/pbkdf2Passwords";
import { r2PhotoStorage } from "../io/r2PhotoStorage";
import { newId, newToken, now } from "../io/system";
import { userOfGoogle } from "../usecases/google";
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
  const requireUser = requireUserWith({ find: sessions.find, renew: renewSession({ sessions, now }), now });
  const enter = enterWith(startSession({ sessions, newToken, now }));

  // ID とパスワード
  const credentials = d1Credentials(env.DB);
  const attempts = d1LoginAttempts(env.DB);
  const password = passwordRoutes({
    signupOpen: signupOpen(stage),
    register: signUp({ credentials, passwords, claimable, newId, now }),
    check: checkLogin({ credentials, attempts, passwords, now }),
    change: changePassword({ credentials, attempts, passwords, sessions, now }),
    enter,
    requireUser,
  });

  // Google（設定が無ければ使わない）
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = env;
  const google = clientId && clientSecret ? googleSignIn({ clientId, clientSecret, fetcher, now }) : null;
  const userOf = userOfGoogle({ googleAccounts: d1GoogleAccounts(env.DB), sessions, claimable, stage, newId, now });

  return {
    requireUser,
    routes: new Hono<AppEnv>()
      .route("/api/auth", loginRoutes({ signupOpen: signupOpen(stage), claimable, googleReady: (url) => google !== null && canReturnTo(url), end: sessions.end }))
      .route("/api/auth/password", password)
      .route("/api/auth/google", googleRoutes({ google, userOf, enter, newToken }))
      .route("/api/owner/me", accountRoutes({ find: accounts.find, rename: accounts.rename, remove: removeAccount({ accounts, sessions, photoStorage: r2PhotoStorage(env.PHOTOS) }) })),
  };
}
