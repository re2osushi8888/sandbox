// 契約テストの道具。HTTP（createApp に Request を渡す）と D1 / R2 の直接の読み書きだけを使う。
// src/worker の中身（関数・定数）は import しない。createApp だけが入口。
import { env } from "cloudflare:workers";
import { vi } from "vitest";
import { createApp, wire } from "..";
import { fakeAssets } from "./assets";

/** 偽の時計の起点。Date だけを偽物にして、期限・並び順・日時を毎回同じにする */
export const BASE_TIME = Date.parse("2030-06-01T00:00:00.000Z");

// ---------------------------------------------------------------- 正規化

/** id・トークン・ハッシュ・日時を、最初に出てきた順の番号つきの印に置き換える */
export class Normalizer {
  private seen = new Map<string, Map<string, number>>();

  private mark(kind: string, value: string): string {
    const kindMap = this.seen.get(kind) ?? this.seen.set(kind, new Map()).get(kind)!;
    const n = kindMap.get(value) ?? kindMap.set(value, kindMap.size + 1).get(value)!;
    return `<${kind}:${n}>`;
  }

  str(value: string): string {
    const pbkdf2 = /^pbkdf2-sha256\$(\d+)\$[^$]+\$[^$]+$/.exec(value);
    if (pbkdf2) return `pbkdf2-sha256$${pbkdf2[1]}$<salt>$<hash>`;
    return value
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (m) => this.mark("id", m))
      .replace(/(?<![0-9a-zA-Z])[0-9a-f]{64}(?![0-9a-zA-Z])/g, (m) => this.mark("hash", m))
      .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/g, (m) => {
        const offset = Date.parse(m) - BASE_TIME;
        // 偽の時計の日時は起点からの秒数で残す（期限の長さの違いを見つけるため）。本物の時計（SQL の既定値）は印だけ
        return offset >= 0 && offset < 400 * 86_400_000 ? `<t+${offset / 1000}s>` : "<real-ts>";
      })
      .replace(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{22,}(?![A-Za-z0-9_-])/g, (m) => this.mark("token", m));
  }

  val(value: unknown): unknown {
    if (typeof value === "string") return this.str(value);
    if (Array.isArray(value)) return value.map((v) => this.val(v));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, this.val(v)]));
    return value;
  }
}

// ---------------------------------------------------------------- D1 の往復を数える

export class Counter {
  trips = 0;
  statements = 0;
  batches: number[] = [];
  reset() {
    this.trips = 0;
    this.statements = 0;
    this.batches = [];
  }
}

type Forward = (...args: unknown[]) => unknown;

/** 数えるために包んだ文。batch には中身の target を渡す */
interface Counted {
  target: D1PreparedStatement;
  bind: (...values: unknown[]) => Counted;
  first: Forward;
  run: Forward;
  all: Forward;
  raw: Forward;
}

function countingDb(real: D1Database, counter: Counter): D1Database {
  const wrap = (target: D1PreparedStatement): Counted => {
    const counted =
      (method: "first" | "run" | "all" | "raw"): Forward =>
      (...args) => (counter.trips++, counter.statements++, Reflect.apply(target[method], target, args));
    return { target, bind: (...values) => wrap(target.bind(...values)), first: counted("first"), run: counted("run"), all: counted("all"), raw: counted("raw") };
  };
  return {
    prepare: (sql: string) => wrap(real.prepare(sql)),
    batch: (statements: Counted[]) => (counter.trips++, counter.statements += statements.length, counter.batches.push(statements.length), real.batch(statements.map((s) => s.target))),
    exec: (sql: string) => (counter.trips++, counter.statements++, real.exec(sql)),
  } as unknown as D1Database;
}

// ---------------------------------------------------------------- 1本のシナリオを流す道具

export interface Opts {
  json?: unknown;
  raw?: BodyInit;
  type?: string;
  headers?: Record<string, string>;
  /** Cookie を直接指定する（古いセッションの再利用など）。null なら Cookie なし */
  cookie?: string | null;
  https?: boolean;
  base?: string;
  /** "local"（既定）、"production"、…。null は APP_ENV が無い状態 */
  appEnv?: string | null;
  google?: boolean;
  photos?: R2Bucket;
}

const RELEVANT = ["content-type", "cache-control", "location", "allow", "x-content-type-options", "content-security-policy"];

/** 応答の本文のうち、テストが読む項目。本文の中身そのものは snapshot が比べる */
export interface Body {
  id: string;
  token: string;
  places: { id: string; name: string; photoIds: string[] }[];
  lists: { name: string; placeIds: string[] }[];
}

export function createHarness(fetcher: typeof fetch, upstream: string[]) {
  const app = createApp({ fetcher });
  const norm = new Normalizer();
  const counter = new Counter();
  const jars = new Map<string, Map<string, string>>();
  const records: string[] = [];
  const d1Lines: string[] = [];
  const hits: { method: string; path: string; status: number }[] = [];
  let n = 0;

  const jar = (actor: string) => jars.get(actor) ?? jars.set(actor, new Map()).get(actor)!;
  const cookieValue = (actor: string, name: string) => jars.get(actor)?.get(name);

  function describeCookie(line: string): { text: string; name: string; value: string; gone: boolean } {
    const [pair, ...attrs] = line.split(/;\s*/);
    const eq = pair!.indexOf("=");
    const name = pair!.slice(0, eq);
    const value = pair!.slice(eq + 1);
    const gone = value === "" || attrs.some((a) => /^max-age=0$/i.test(a));
    return { text: [`${name}=${value === "" ? "<empty>" : "<value>"}`, ...attrs].join("; "), name, value, gone };
  }

  async function r(label: string, actor: string | null, method: string, path: string, o: Opts = {}) {
    // 1リクエストごとに1秒進める（並びの同点を避け、日時を毎回同じにする）
    vi.setSystemTime(Date.now() + 1000);
    const base = o.base ?? (o.https ? "https://osusume.example" : "http://localhost");
    const headers = new Headers(o.headers);
    let body: BodyInit | undefined;
    if (o.json !== undefined) {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(o.json);
    } else if (o.raw !== undefined) {
      body = o.raw;
    }
    if (o.type) headers.set("Content-Type", o.type);
    const cookie = o.cookie !== undefined ? o.cookie : actor ? [...jar(actor)].map(([k, v]) => `${k}=${v}`).join("; ") : "";
    if (cookie) headers.set("Cookie", cookie);

    upstream.length = 0;
    counter.reset();
    const bindings: Record<string, unknown> = {
      ...env,
      ASSETS: fakeAssets,
      DB: countingDb(env.DB, counter),
      PHOTOS: o.photos ?? env.PHOTOS,
      APP_ENV: o.appEnv === null ? undefined : (o.appEnv ?? "local"),
      GOOGLE_CLIENT_ID: o.google ? "test-client-id" : "",
      GOOGLE_CLIENT_SECRET: o.google ? "test-client-secret" : "",
    };
    const res = await app.request(base + path, { method, headers, body }, bindings);
    hits.push({ method, path: path.split("?")[0]!, status: res.status });

    const type = res.headers.get("content-type") ?? "";
    let parsed: unknown;
    let shown: string;
    if (type.startsWith("image/")) {
      const bytes = await res.arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).slice(0, 4);
      parsed = { binary: bytes.byteLength, sum: [...digest].map((b) => b.toString(16).padStart(2, "0")).join("") };
      shown = `binary ${JSON.stringify(parsed)}`;
    } else {
      const text = await res.text();
      if (text === "") {
        parsed = null;
        shown = "(empty)";
      } else if (type.includes("json")) {
        parsed = JSON.parse(text);
        shown = JSON.stringify(norm.val(parsed));
      } else {
        parsed = text;
        shown = `text ${JSON.stringify(norm.str(text))}`;
      }
    }

    const lines: string[] = [];
    for (const name of RELEVANT) {
      const v = res.headers.get(name);
      if (v !== null) lines.push(`  ${name}: ${norm.str(v)}`);
    }
    for (const raw of res.headers.getSetCookie()) {
      const c = describeCookie(raw);
      lines.push(`  set-cookie: ${norm.str(c.text)}`);
      if (!actor) continue;
      if (c.gone) jar(actor).delete(c.name);
      else jar(actor).set(c.name, c.value);
    }
    const envTag = o.appEnv === undefined ? "" : ` env=${o.appEnv === null ? "unset" : o.appEnv}`;
    const id = String(++n).padStart(4, "0");
    const head = `#${id} [${label}] ${actor ?? "anon"}${envTag} ${method} ${norm.str(decodeURI(path))}`;
    records.push([head, `  -> ${res.status}`, ...lines, `  body: ${shown}`, ...upstream.map((u) => `  upstream: ${norm.str(u)}`)].join("\n"));
    d1Lines.push(`#${id} ${method} ${norm.str(decodeURI(path))} -> ${res.status} | round trips ${counter.trips} | statements ${counter.statements} | batches [${counter.batches.join(",")}]`);
    return { status: res.status, body: parsed as Body, headers: res.headers };
  }

  // ---- 最後の状態

  async function dumpTables(title: string): Promise<string> {
    const { results: tables } = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY name",
    ).all<{ name: string }>();
    const out = [`== ${title}: tables ==`];
    for (const { name } of tables) {
      const { results } = await env.DB.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all();
      out.push(`-- ${name} (${results.length} rows)`);
      // 番号は入れた順に振り、行は並べ直して出す（1回の書き込みの中で入れる順が変わっても、同じ中身なら同じになる）
      out.push(...results.map((row) => JSON.stringify(norm.val(row))).sort());
    }
    return out.join("\n");
  }

  async function dumpR2(title: string): Promise<string> {
    const lines: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await env.PHOTOS.list({ cursor, include: ["httpMetadata"] });
      for (const o of page.objects) lines.push(`${norm.str(o.key)} size=${o.size} type=${o.httpMetadata?.contentType ?? "-"}`);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return [`== ${title}: R2 keys ==`, ...lines.sort()].join("\n");
  }

  /**
   * アプリに登録されている経路のうち、成功（2xx / 3xx）した要求が1つも無いもの。
   * 経路の一覧はアプリ自身から取るので、経路を足して契約を書き忘れると失敗する
   */
  function uncoveredRoutes(): { all: string[]; missing: string[] } {
    const { routes } = wire({ env, fetcher });
    const specific = routes.filter((route) => route.method !== "ALL");
    // ALL は middleware の登録にも使われる。メソッドを決めた経路が同じパスに無いものだけを経路とみなす
    const catchAll = routes.filter((route) => route.method === "ALL" && !route.path.includes("*") && !specific.some((s) => s.path === route.path));
    const all = [...new Set([...specific, ...catchAll].map((route) => `${route.method} ${route.path}`))].sort();
    const missing = all.filter((key) => {
      const [method, path] = key.split(" ") as [string, string];
      const pattern = new RegExp(`^${path.replace(/:[^/]+/g, "[^/]+")}$`);
      return !hits.some((hit) => (method === "ALL" || hit.method === method) && pattern.test(hit.path) && hit.status < 400);
    });
    return { all, missing };
  }

  return { r, jar, cookieValue, records, d1Lines, dumpTables, dumpR2, norm, uncoveredRoutes };
}

export async function resetAll(): Promise<void> {
  for (const table of ["api_keys", "list_proposals", "saved_lists", "received_links", "invitations", "login_attempts", "passwords", "sessions", "list_places", "lists", "photos", "place_tags", "places", "friends", "questions", "users", "search_cache"]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  let cursor: string | undefined;
  do {
    const page = await env.PHOTOS.list({ cursor });
    if (page.objects.length) await env.PHOTOS.delete(page.objects.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}

/** 1つのメソッドだけ壊した R2（500 と、消せなかったときの後始末の確認用） */
export function brokenBucket(method: "get" | "delete"): R2Bucket {
  return new Proxy(env.PHOTOS, {
    get(target, prop) {
      if (prop === method) return async () => { throw new Error("r2 is down"); };
      const value: unknown = Reflect.get(target, prop);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
