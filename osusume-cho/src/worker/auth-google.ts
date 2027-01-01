import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { type AppEnv, randomToken } from "./http";
import { claimableUser, currentUser, signupOpen, startSession } from "./session";
import { cleanName, NAME_MAX } from "./users";

// Google ログイン（設定が無ければ使わない。OpenID Connect の認可コード + PKCE）。受け取るのは名前・メール・アイコンだけ

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
// __Host- は、ほかのサブドメインから偽の値を入れられないようにする（https だけ）
const isHttps = (c: Context) => new URL(c.req.url).protocol === "https:";
const attemptCookie = (c: Context) => (isHttps(c) ? "__Host-osusume_oauth" : "osusume_oauth");

/** Google は、https か localhost にしか戻ってこられない。LAN のアドレスでは使えない */
export function googleReady(c: Context<AppEnv>): boolean {
  const { protocol, hostname } = new URL(c.req.url);
  return Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET) && (protocol === "https:" || hostname === "localhost");
}

const redirectUri = (c: Context) => `${new URL(c.req.url).origin}/api/auth/google/callback`;

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

export interface GoogleProfile {
  sub: string;
  name: string;
  email: string | null;
  picture: string | null;
}

/**
 * ID トークンの中身を確かめて読む。Google のトークンの窓口から TLS で直接受け取ったものだけを渡すので、
 * 署名は確かめない（OpenID Connect Core 3.1.3.7 の 6）。画面や友達から届いたトークンには使わない
 */
export function readIdToken(idToken: unknown, clientId: string, nonce: string, now = Date.now()): GoogleProfile | null {
  if (typeof idToken !== "string") return null;
  let claims: Record<string, unknown>;
  try {
    const payload = idToken.split(".")[1]!.replaceAll("-", "+").replaceAll("_", "/");
    claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), (ch) => ch.charCodeAt(0)))) as Record<string, unknown>;
  } catch {
    return null;
  }
  const { iss, aud, exp, sub, name, email, picture } = claims;
  if (!ISSUERS.includes(iss as string) || aud !== clientId || claims.nonce !== nonce) return null;
  if (typeof exp !== "number" || exp * 1000 <= now || typeof sub !== "string" || !sub) return null;
  return {
    sub,
    name: typeof name === "string" ? [...cleanName(name)].slice(0, NAME_MAX).join("") : "",
    email: typeof email === "string" ? email : null,
    picture: typeof picture === "string" && picture.startsWith("https://") ? picture : null,
  };
}

/** Google のアカウントに対応する人。初めてなら、ログイン中の人につなぐか、新しく作る。登録を閉じていれば null */
async function userFor(c: Context<AppEnv>, profile: GoogleProfile): Promise<string | null> {
  const { sub, name, email, picture } = profile;
  const db = c.env.DB;
  const known = await db.prepare("UPDATE users SET email = ?, picture = ? WHERE google_sub = ? RETURNING id").bind(email, picture, sub).first<{ id: string }>();
  if (known) return known.id;

  const target = (await currentUser(c)) ?? (await claimableUser(c.env));
  if (target) {
    await db.prepare("INSERT OR IGNORE INTO users (id, created_at) VALUES (?, ?)").bind(target, new Date().toISOString()).run();
    const { meta } = await db
      .prepare("UPDATE users SET google_sub = ?, email = ?, picture = ?, name = CASE name WHEN '' THEN ? ELSE name END WHERE id = ? AND google_sub IS NULL")
      .bind(sub, email, picture, name, target)
      .run();
    if (meta.changes > 0) return target;
  }
  if (!signupOpen(c.env)) return null;
  // 同時に2回来ても、1人だけ作る
  await db.prepare("INSERT OR IGNORE INTO users (id, name, google_sub, email, picture, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), name, sub, email, picture, new Date().toISOString())
    .run();
  return (await db.prepare("SELECT id FROM users WHERE google_sub = ?").bind(sub).first<{ id: string }>())!.id;
}

export const google = new Hono<AppEnv>();

google.get("/", async (c) => {
  if (!googleReady(c)) return c.redirect("/?login=unavailable");
  const [state, nonce, verifier] = [randomToken(), randomToken(), randomToken() + randomToken()];
  // ログインを始めたブラウザにだけ持たせ、戻ってきたときに照らし合わせる
  setCookie(c, attemptCookie(c), [state, nonce, verifier].join("."), {
    httpOnly: true,
    sameSite: "Lax",
    secure: isHttps(c),
    path: "/",
    maxAge: 600,
  });
  const challenge = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const params = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(c),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: base64url(challenge),
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  c.header("Cache-Control", "no-store");
  return c.redirect(`${AUTHORIZE_URL}?${params}`);
});

google.get("/callback", async (c) => {
  const [state, nonce, verifier] = getCookie(c, attemptCookie(c))?.split(".") ?? [];
  deleteCookie(c, attemptCookie(c), { path: "/", secure: isHttps(c) });
  c.header("Cache-Control", "no-store");
  if (!googleReady(c) || !state || !nonce || !verifier || c.req.query("state") !== state) return c.redirect("/?login=failed");
  if (c.req.query("error") === "access_denied") return c.redirect("/?login=cancelled");
  const code = c.req.query("code");
  if (!code) return c.redirect("/?login=failed");

  let profile: GoogleProfile | null = null;
  try {
    const res = await c.get("fetcher")(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        code,
        client_id: c.env.GOOGLE_CLIENT_ID,
        client_secret: c.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri(c),
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json()) as { id_token?: unknown; error?: unknown };
    if (!res.ok) console.error("Google がログインを断りました", res.status, body.error);
    else profile = readIdToken(body.id_token, c.env.GOOGLE_CLIENT_ID, nonce);
  } catch (error) {
    console.error("Google とのやりとりに失敗しました", error);
  }
  if (!profile) return c.redirect("/?login=failed");
  const userId = await userFor(c, profile);
  if (!userId) return c.redirect("/?login=closed");
  await startSession(c, userId);
  return c.redirect("/");
});
