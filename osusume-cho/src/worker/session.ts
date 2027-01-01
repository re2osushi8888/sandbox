import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { isLocal } from "./guard";
import { type AppEnv, randomToken } from "./http";

/** Mac のローカルで使う帳面の持ち主。ログインを付ける前からのデータは、この人のもの */
export const LOCAL_USER_ID = "owner";

const DAY = 86_400_000;
const SESSION_DAYS = 90;
// 残りがこれより短くなったら延ばす。使い続けている人は、ログインし直さずにすむ
const RENEW_BELOW_DAYS = 60;

const isHttps = (c: Context) => new URL(c.req.url).protocol === "https:";
// __Host- は、https で、ほかのサブドメインから上書きされない Cookie。ローカルの http では使えない
const cookieName = (c: Context) => (isHttps(c) ? "__Host-osusume" : "osusume_session");

async function hashOf(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const expiry = () => new Date(Date.now() + SESSION_DAYS * DAY).toISOString();

const giveCookie = (c: Context, token: string) =>
  setCookie(c, cookieName(c), token, { httpOnly: true, sameSite: "Lax", secure: isHttps(c), path: "/", maxAge: (SESSION_DAYS * DAY) / 1000 });

/** ログインした状態にする。前のセッションと、期限の切れたものは消す */
export async function startSession(c: Context<AppEnv>, userId: string): Promise<void> {
  const old = getCookie(c, cookieName(c));
  const token = randomToken();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ? OR expires_at <= ?").bind(old ? await hashOf(old) : "", new Date().toISOString()),
    c.env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(await hashOf(token), userId, expiry()),
  ]);
  giveCookie(c, token);
}

export async function endSession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, cookieName(c));
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await hashOf(token)).run();
  deleteCookie(c, cookieName(c), { path: "/", secure: isHttps(c) });
}

/** ほかの端末をログアウトさせる。いま使っている端末だけ残す */
export async function endOtherSessions(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, cookieName(c)) ?? "";
  await c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").bind(c.get("userId"), await hashOf(token)).run();
}

async function findSession(c: Context<AppEnv>) {
  const token = getCookie(c, cookieName(c));
  if (!token) return null;
  const hash = await hashOf(token);
  const row = await c.env.DB.prepare("SELECT user_id, expires_at FROM sessions WHERE token_hash = ? AND expires_at > ?")
    .bind(hash, new Date().toISOString())
    .first<{ user_id: string; expires_at: string }>();
  return row && { ...row, token, hash };
}

export const currentUser = async (c: Context<AppEnv>): Promise<string | null> => (await findSession(c))?.user_id ?? null;

/** 公開したあと誰が登録できるかは、まだ決めていない。決めるまでは、どのログイン方法でも Mac の中だけ */
export const signupOpen = (env: Cloudflare.Env) => isLocal(env);

/**
 * ログインの方法がまだ1つも無い、ローカルの帳面。最初に登録した人のものにする。
 * 公開したあとは必ず null（知らない人に渡さない）
 */
export async function claimableUser(env: Cloudflare.Env): Promise<string | null> {
  if (!isLocal(env)) return null;
  const used = await env.DB.prepare("SELECT 1 FROM users WHERE id = ?1 AND (google_sub IS NOT NULL OR EXISTS (SELECT 1 FROM passwords WHERE user_id = ?1))").bind(LOCAL_USER_ID).first();
  return used ? null : LOCAL_USER_ID;
}

/** ログインしている人だけ通し、userId を決める。自分用の API は、必ずこの userId で絞って読み書きする */
export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const session = await findSession(c);
  if (!session) return c.json({ error: "login_required" }, 401);
  c.set("userId", session.user_id);
  await next();
  if (Date.parse(session.expires_at) - Date.now() < RENEW_BELOW_DAYS * DAY) {
    const { meta } = await c.env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").bind(expiry(), session.hash).run();
    // ログアウトや退会で消えたセッションの Cookie は、もどさない
    if (meta.changes > 0) giveCookie(c, session.token);
  }
});
