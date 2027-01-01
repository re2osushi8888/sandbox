import type { Context } from "hono";
import { createMiddleware } from "hono/factory";

export type Fetcher = typeof fetch;

export interface AppEnv {
  Bindings: Cloudflare.Env;
  /** userId は、ログインしている人（session.ts の requireUser が入れる） */
  Variables: { fetcher: Fetcher; userId: string };
}

/** 画面にそのまま出せる日本語の message を持つエラー。onError が `{ error }` にする */
export class HttpError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 413 | 429 | 502,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string) => new HttpError(400, message);

// 存在しない・止めた・期限切れ・非公開をトークンや写真の持ち主に区別させないため、全部この応答を使う
export const notFound = () => Response.json({ error: "not_found" }, { status: 404 });

/** 自分用の画面向け。トークンは関係しないので、何が無いかを日本語で言ってよい */
export const ownerNotFound = (what: string) => new HttpError(404, `${what}が見つかりません`);

/**
 * Origin が付いていて、このサーバーと同じでないリクエストを断る。
 * ほかのサイトのページから、ログイン中の人の Cookie や localhost の API を使われるのを止める
 */
export const sameOriginOnly = createMiddleware<AppEnv>(async (c, next) => {
  const origin = c.req.header("Origin");
  if (origin !== undefined && origin !== new URL(c.req.url).origin) {
    return c.json({ error: "forbidden" }, 403);
  }
  await next();
});

/** 読みながら数える。Content-Length は信用しない。超えたら null */
export async function readLimited(request: Request, maxBytes: number): Promise<Uint8Array | null> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

const JSON_LIMIT = 64 * 1024;

/**
 * JSON の本文を読む。application/json だけ受け付けるのは、ほかのサイトの form や
 * text/plain の送信（事前確認なしで飛ぶ）で書き込まれないようにするため
 */
export async function readJson(c: Context<AppEnv>): Promise<unknown> {
  const type = c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") throw badRequest("Content-Type は application/json にしてください");
  const bytes = await readLimited(c.req.raw, JSON_LIMIT);
  if (!bytes) throw new HttpError(413, "送るデータが大きすぎます");
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw badRequest("JSON として読み取れませんでした");
  }
}

export function randomToken(): string {
  // 192 ビット（要件は 128 ビット以上）。URL にそのまま入れられる base64url
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
