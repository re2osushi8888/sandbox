import { env } from "cloudflare:workers";
import { beforeEach } from "vitest";
import { createApp } from "../index";
import type { Fetcher } from "../ports/system";
import { fakeAssets } from "./assets";

const TABLES = ["api_keys", "list_proposals", "saved_lists", "received_links", "invitations", "login_attempts", "passwords", "sessions", "lists", "photos", "place_tags", "places", "friends", "questions", "users", "search_cache"];

/** テストで使う2人。owner がふだんの持ち主で、other はほかの人 */
const USERS = ["owner", "other"];
export const cookieOf = (user: string) => `osusume_session=session-of-${user}`;

async function addUsers() {
  for (const user of USERS) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`session-of-${user}`));
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    await env.DB.batch([
      env.DB.prepare("INSERT INTO users (id, created_at) VALUES (?, '2026-01-01T00:00:00.000Z')").bind(user),
      env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(hash, user, new Date(Date.now() + 80 * 86_400_000).toISOString()),
    ]);
  }
}

/** 各テストの前に、D1 と R2 を空にする */
export function resetStorage() {
  beforeEach(async () => {
    for (const table of TABLES) await env.DB.prepare(`DELETE FROM ${table}`).run();
    await addUsers();
    const { objects } = await env.PHOTOS.list();
    if (objects.length) await env.PHOTOS.delete(objects.map((o) => o.key));
  });
}

/** 外への通信が起きたら失敗する。使わないはずのテストで通信が起きていないことの確認にもなる */
export const noNetwork: Fetcher = async (input) => {
  throw new Error(`想定外の外部通信: ${String(input instanceof Request ? input.url : input)}`);
};

export interface Call {
  (path: string, init?: RequestInit, options?: { appEnv?: string | undefined; PHOTOS?: R2Bucket; vars?: Partial<Cloudflare.Env> }): Promise<Response>;
}

/** 本番と同じ Worker に、実際のローカル D1 / R2 を渡して呼ぶ。user でログインした状態になる（null ならログインなし） */
export function makeCall(fetcher: Fetcher = noNetwork, user: string | null = "owner"): Call {
  const app = createApp({ fetcher });
  return (path, init = {}, options = {}) => {
    const headers = new Headers(init.headers);
    if (user && !headers.has("Cookie")) headers.set("Cookie", cookieOf(user));
    return Promise.resolve(
      app.request(path, { ...init, headers }, {
        ...env,
        ASSETS: fakeAssets,
        DB: env.DB,
        PHOTOS: options.PHOTOS ?? env.PHOTOS,
        // appEnv を undefined にして渡したときは「APP_ENV が無い」状態にする
        APP_ENV: "appEnv" in options ? options.appEnv : "local",
        ...options.vars,
      }),
    );
  };
}

export const send = (call: Call, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  call(path, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

// oxlint-disable-next-line typescript/no-explicit-any -- テストで応答を読むとき、形を毎回書かずに中を確かめるため
export async function jsonOf<T = any>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

interface PlaceInput {
  id: string;
  name?: string;
  status?: "want" | "went";
  visibility?: "private" | "friends";
  wentAt?: string | null;
  note?: string;
  reason?: string;
  sourceName?: string | null;
  address?: string | null;
  googleUrl?: string | null;
  questionId?: string | null;
  userId?: string;
}

/** API を通さず行を直接入れる（公開条件の検証用） */
export function insertPlace(p: PlaceInput) {
  const status = p.status ?? "went";
  const name = p.name ?? p.id;
  return env.DB.prepare(
    `INSERT INTO places (id, status, visibility, name, note, lat, lon, area, address, google_url, reason, source_name,
       visited_month, question_id, went_at, user_id)
     VALUES (?, ?, ?, ?, ?, 35.68, 139.76, '千代田区', ?, ?, ?, ?, '2026-10', ?, ?, ?)`,
  )
    .bind(
      p.id,
      status,
      p.visibility ?? (status === "went" ? "friends" : "private"),
      name,
      p.note ?? `${name}のメモ`,
      p.address ?? null,
      p.googleUrl ?? null,
      p.reason ?? "",
      p.sourceName ?? null,
      p.questionId ?? null,
      p.wentAt === undefined ? (status === "went" ? "2026-01-01T00:00:00.000Z" : null) : p.wentAt,
      p.userId ?? "owner",
    )
    .run();
}

export async function insertPhoto(id: string, placeId: string, position: number, bytes: number[] = [1]) {
  const key = `test/${id}`;
  await env.PHOTOS.put(key, new Uint8Array(bytes));
  await env.DB.prepare("INSERT INTO photos (id, place_id, r2_key, content_type, position) VALUES (?, ?, ?, 'image/jpeg', ?)")
    .bind(id, placeId, key, position)
    .run();
  return key;
}

export const jpegRequest = (body: BodyInit, headers: Record<string, string> = { "Content-Type": "image/jpeg" }): RequestInit => ({
  method: "POST",
  headers,
  body,
});

/** AI のキーを行で直接入れて、その値を返す */
export async function insertKey(user = "owner", { canEdit = false, id = `key-${user}`, name = "Claude" } = {}) {
  const token = `osu_test-key-of-${id}-0123456789`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  await env.DB.prepare("INSERT INTO api_keys (id, user_id, name, hash, can_edit, created_at) VALUES (?, ?, ?, ?, ?, '2026-01-01T00:00:00.000Z')")
    .bind(id, user, name, hash, canEdit ? 1 : 0)
    .run();
  return token;
}
