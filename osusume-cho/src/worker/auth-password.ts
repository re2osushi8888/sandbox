import { Hono } from "hono";
import { type AppEnv, badRequest, HttpError, readJson } from "./http";
import { claimableUser, endOtherSessions, requireUser, signupOpen, startSession } from "./session";
import { parseFields } from "./validate";

// ID とパスワードのログイン

/** Workers の WebCrypto が受け付ける上限。回数はハッシュと一緒に持つので、あとから変えられる */
const ITERATIONS = 100_000;
const MIN_PASSWORD = 8;
const MAX_ATTEMPTS = 10;
const WINDOW_MINUTES = 15;

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (ch) => ch.charCodeAt(0));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return ["pbkdf2-sha256", ITERATIONS, toBase64(salt), toBase64(await derive(password, salt, ITERATIONS))].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, iterations, salt, hash] = stored.split("$");
  const [actual, expected] = [await derive(password, fromBase64(salt!), Number(iterations)), fromBase64(hash!)];
  // 途中で打ち切らず、全部比べる
  return actual.length === expected.length && actual.reduce((diff, byte, i) => diff | (byte ^ expected[i]!), 0) === 0;
}

const loginId = (value: unknown): string => {
  const id = typeof value === "string" ? value.normalize("NFKC").trim().toLowerCase() : "";
  if (!/^[a-z0-9_.-]{3,30}$/.test(id)) throw badRequest("IDは、半角の英数字と _ . - で、3〜30文字にしてください");
  return id;
};

const newPassword = (value: unknown): string => {
  if (typeof value !== "string" || [...value].length < MIN_PASSWORD) throw badRequest(`パスワードは${MIN_PASSWORD}文字以上にしてください`);
  if (value.length > 200) throw badRequest("パスワードが長すぎます");
  return value;
};

/** 確かめるために打ったパスワード。空白も含めて、打ったとおりに扱う */
const givenPassword = (value: unknown): string => {
  if (typeof value !== "string" || value.length > 200) throw badRequest("パスワードを入力してください");
  return value;
};

function taken(error: unknown): unknown {
  const column = /UNIQUE constraint failed: passwords\.(\w+)/.exec(String(error))?.[1];
  if (column === "login_id") return new HttpError(409, "そのIDはもう使われています。別のIDにしてください");
  // 同時に2回登録したとき。先の1回が通っている
  if (column === "user_id") return new HttpError(409, "登録はもう済んでいます。画面を読み込み直してください");
  return error;
}

const INSERT = "INSERT INTO passwords (user_id, login_id, hash) VALUES (?, ?, ?)";

/** 確かめる前に1回と数える。同時に何度試しても、上限を超えない */
async function countAttempt(db: D1Database, id: string): Promise<void> {
  const now = new Date();
  const oldest = new Date(now.getTime() - WINDOW_MINUTES * 60_000).toISOString();
  const [, counted] = await db.batch<{ count: number }>([
    db.prepare("DELETE FROM login_attempts WHERE since <= ?").bind(oldest),
    db.prepare("INSERT INTO login_attempts (login_id, count, since) VALUES (?, 1, ?) ON CONFLICT (login_id) DO UPDATE SET count = count + 1 RETURNING count").bind(id, now.toISOString()),
  ]);
  if (counted!.results[0]!.count > MAX_ATTEMPTS) throw new HttpError(429, `何度も間違えたため、いまは試せません。${WINDOW_MINUTES}分ほど待ってください`);
}

const clearAttempts = (db: D1Database, id: string) => db.prepare("DELETE FROM login_attempts WHERE login_id = ?").bind(id).run();

export const password = new Hono<AppEnv>();

password.post("/signup", async (c) => {
  if (!signupOpen(c.env)) return c.json({ error: "いまは新しく登録できません" }, 403);
  const input = parseFields(await readJson(c), { id: loginId, password: newPassword });
  if (!input.id || !input.password) throw badRequest("IDとパスワードを入力してください");
  const hash = await hashPassword(input.password);
  // ログインを付ける前からの帳面があれば、最初に登録した人のものにする
  const claimed = await claimableUser(c.env);
  const userId = claimed ?? crypto.randomUUID();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(claimed ? "INSERT OR IGNORE INTO users (id, created_at) VALUES (?, ?)" : "INSERT INTO users (id, created_at) VALUES (?, ?)").bind(userId, new Date().toISOString()),
      c.env.DB.prepare(INSERT).bind(userId, input.id, hash),
    ]);
  } catch (error) {
    throw taken(error);
  }
  await startSession(c, userId);
  return c.json({ ok: true }, 201);
});

const WRONG = "IDかパスワードが違います";
// ID が無いときも同じだけ計算し、かかる時間から ID の有無を知られないようにする
const NOBODY = `pbkdf2-sha256$${ITERATIONS}$${btoa("no such user....")}$${btoa("x".repeat(32))}`;

password.post("/login", async (c) => {
  const input = parseFields(await readJson(c), {
    id: (value) => (typeof value === "string" ? value.normalize("NFKC").trim().toLowerCase().slice(0, 100) : ""),
    password: givenPassword,
  });
  if (!input.id || !input.password) throw badRequest("IDとパスワードを入力してください");
  await countAttempt(c.env.DB, input.id);
  const row = await c.env.DB.prepare("SELECT user_id, hash FROM passwords WHERE login_id = ?").bind(input.id).first<{ user_id: string; hash: string }>();
  const ok = await verifyPassword(input.password, row?.hash ?? NOBODY);
  if (!row || !ok) throw badRequest(WRONG);
  await clearAttempts(c.env.DB, input.id);
  await startSession(c, row.user_id);
  return c.json({ ok: true });
});

/** ログインしている人が、パスワードを変える。まだ無い人（Google だけの人など）は、ID と一緒に決める */
password.put("/", requireUser, async (c) => {
  const input = parseFields(await readJson(c), { id: loginId, current: givenPassword, password: newPassword });
  if (!input.password) throw badRequest("新しいパスワードを入力してください");
  const db = c.env.DB;
  const userId = c.get("userId");
  const row = await db.prepare("SELECT login_id, hash FROM passwords WHERE user_id = ?").bind(userId).first<{ login_id: string; hash: string }>();
  if (row) {
    if (input.id !== undefined) throw badRequest("IDは変えられません");
    await countAttempt(db, row.login_id);
    if (!(await verifyPassword(input.current ?? "", row.hash))) throw badRequest("いまのパスワードが違います");
    await clearAttempts(db, row.login_id);
    await db.prepare("UPDATE passwords SET hash = ? WHERE user_id = ?").bind(await hashPassword(input.password), userId).run();
  } else {
    if (!input.id) throw badRequest("IDを入力してください");
    try {
      await db.prepare(INSERT).bind(userId, input.id, await hashPassword(input.password)).run();
    } catch (error) {
      throw taken(error);
    }
  }
  // 知られたかもしれないので、ほかの端末はログアウトさせる
  await endOtherSessions(c);
  return c.json({ ok: true });
});
