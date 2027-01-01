import { Hono } from "hono";
import type { Me } from "../shared/types";
import { type AppEnv, badRequest, readJson } from "./http";
import { deletePhotoObjects } from "./photos";
import { endSession } from "./session";
import { parseFields, text } from "./validate";

export const NAME_MAX = 20;

/** 改行などの見えない文字を除く（友達の画面の見出しに出るため） */
export const cleanName = (name: string) => name.replace(/[\p{Cc}\p{Cf}]/gu, "").trim();

const getMe = (db: D1Database, id: string) =>
  db.prepare("SELECT u.id, u.name, u.email, u.picture, u.google_sub IS NOT NULL AS linked, p.login_id AS loginId FROM users u LEFT JOIN passwords p ON p.user_id = u.id WHERE u.id = ?").bind(id).first<Omit<Me, "linked"> & { linked: number }>();

export const me = new Hono<AppEnv>();

me.get("/", async (c) => {
  const row = (await getMe(c.env.DB, c.get("userId")))!;
  return c.json<Me>({ ...row, linked: row.linked === 1 }, 200, { "Cache-Control": "no-store" });
});

me.patch("/", async (c) => {
  const { name } = parseFields(await readJson(c), { name: text("名前", NAME_MAX) });
  if (name === undefined) throw badRequest("名前を入力してください");
  await c.env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(cleanName(name), c.get("userId")).run();
  const row = (await getMe(c.env.DB, c.get("userId")))!;
  return c.json<Me>({ ...row, linked: row.linked === 1 });
});

// 場所・写真・リスト・リンク・質問・ログインの記録を、全部消す
me.delete("/", async (c) => {
  const userId = c.get("userId");
  const { results } = await c.env.DB.prepare("SELECT ph.r2_key FROM photos ph JOIN places p ON p.id = ph.place_id WHERE p.user_id = ?")
    .bind(userId)
    .all<{ r2_key: string }>();
  await endSession(c);
  await c.env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId).run();
  // R2 が1回に消せるのは 1000 件まで
  for (let i = 0; i < results.length; i += 1000) await deletePhotoObjects(c.env.PHOTOS, results.slice(i, i + 1000).map((row) => row.r2_key));
  return c.json({ ok: true });
});
