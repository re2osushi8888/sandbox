import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const KEY_FILE = path.join(import.meta.dirname, ".owner-key");
const COOKIE = "osusume_owner";

export function ownerKey(): string {
  if (!existsSync(KEY_FILE)) writeFileSync(KEY_FILE, randomBytes(18).toString("base64url"), { mode: 0o600 });
  return readFileSync(KEY_FILE, "utf8").trim();
}

const isLoopback = (address = "") => /^(::ffff:)?127\./.test(address) || address === "::1";

type Headers = Record<string, string | string[] | undefined>;

// Mac 上のトンネルやプロキシは、外からの接続を loopback から中継してくる。これらの印があれば、中継されたものとみなす
const PROXY_HEADERS = ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-port", "x-real-ip", "forwarded", "cf-connecting-ip", "cf-ray"];
const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/i;

/**
 * 鍵なしで通してよい接続か。この Mac の画面から直接開いたときだけ。
 * loopback からでも、Host が localhost / 127.0.0.1 でない、または中継の印がある接続は、外から来たものかもしれない
 */
export function isTrustedLocal(remoteAddress: string | undefined, headers: Headers): boolean {
  if (!isLoopback(remoteAddress)) return false;
  const host = headers.host;
  if (typeof host !== "string" || !LOCAL_HOST.test(host)) return false;
  return !PROXY_HEADERS.some((name) => headers[name] !== undefined);
}

const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

// 鍵なしで返してよいものを、許す側で列挙する。ここに無い URL（自分用の API、/mcp、Worker のソース、
// migrations、seed、test、docs、設定ファイルなど）は、鍵が無ければすべて 403
const OPEN_PREFIXES = ["/b/", "/l/", "/q/", "/api/b/", "/api/l/", "/api/q/", "/@vite/", "/@id/", "/node_modules/", "/src/client/"];
const OPEN_EXACT = new Set(["/", "/index.html", "/@react-refresh", "/icon.svg", "/apple-touch-icon.png", "/favicon.ico", "/src/shared/region.ts"]);

// AI のキーの形（src/worker/domain/apiKey.ts の KEY_PREFIX）。本物かどうかは worker が確かめ、違えば 401 を返す
const API_KEY = /^Bearer osu_[A-Za-z0-9_-]{22,}$/;

/** /mcp だけは、キーを付けた要求を worker に渡す。worker は、正しいキーが無ければ何も返さない */
export const isKeyedMcp = (rawUrl: string, authorization: string | undefined): boolean => rawUrl.split("?")[0] === "/mcp" && API_KEY.test(authorization ?? "");

/** 鍵なしで開けるか。読み方が分かれうる URL（%、バックスラッシュ、//、..）は断る */
export function isOpenToAnyone(rawUrl: string): boolean {
  let pathname: string;
  try {
    pathname = decodeURIComponent(rawUrl.split(/[?#]/)[0]!);
  } catch {
    return false;
  }
  if (/%|\\|\/\/|(^|\/)\.\.?(\/|$)/.test(pathname)) return false;
  return OPEN_EXACT.has(pathname) || OPEN_PREFIXES.some((prefix) => pathname.startsWith(prefix) && pathname.length > prefix.length);
}

/**
 * 開発サーバーを Wi-Fi に開いたとき、自分用の API とソースを鍵で守る。
 * Host は偽れるので接続元のアドレスで見分けるが、トンネルは loopback から来るので、Host と中継の印も見る。
 * この Mac の localhost から直接開いたときだけ、鍵なしで使える
 */
export function ownerGate(): Plugin {
  return {
    name: "owner-gate",
    configureServer(server) {
      const key = ownerKey();
      server.middlewares.use((req, res, next) => {
        if (isTrustedLocal(req.socket.remoteAddress, req.headers) || isKeyedMcp(req.url ?? "", req.headers.authorization)) return next();

        const rawUrl = req.url ?? "/";
        const given = /^\/\?key=([\w-]+)$/.exec(rawUrl)?.[1];
        if (given && same(given, key)) {
          res.writeHead(302, {
            Location: "/",
            "Set-Cookie": `${COOKIE}=${key}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`,
            "Cache-Control": "no-store",
          });
          return res.end();
        }

        const cookie = req.headers.cookie?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
        if ((cookie && same(cookie.slice(COOKIE.length + 1), key)) || isOpenToAnyone(rawUrl)) return next();
        res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "owner_only" }));
      });
    },
  };
}
