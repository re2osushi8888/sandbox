import { Hono } from "hono";
import type { AuthOptions } from "../shared/types";
import { google, googleReady } from "./auth-google";
import { password } from "./auth-password";
import type { AppEnv } from "./http";
import { claimableUser, endSession, signupOpen } from "./session";

// ログインの入口。方法ごとに1ファイルで、どれも最後に startSession(c, userId) を呼ぶだけ。
// 方法を足す・外すときは、ここの route と options だけを変える（ほかの API は userId しか見ない）

export const auth = new Hono<AppEnv>();

auth.get("/", async (c) =>
  c.json<AuthOptions>({ google: googleReady(c), signup: signupOpen(c.env), claims: (await claimableUser(c.env)) !== null }),
);

auth.route("/password", password);
auth.route("/google", google);

auth.post("/logout", async (c) => {
  await endSession(c);
  return c.json({ ok: true });
});
