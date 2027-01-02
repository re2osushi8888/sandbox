import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";
import { disableNeedsReason } from "./rules/disable-needs-reason.ts";
import { layerImports } from "./rules/layer-imports.ts";
import { noDirectNavigation } from "./rules/no-direct-navigation.ts";
import { noDirectNetwork } from "./rules/no-direct-network.ts";
import { noDirectStorage } from "./rules/no-direct-storage.ts";
import { noInsourceTest } from "./rules/no-insource-test.ts";
import { noJapaneseText } from "./rules/no-japanese-text.ts";
import { noSkipOnly } from "./rules/no-skip-only.ts";
import { noTestFileInDomain } from "./rules/no-test-file-in-domain.ts";
import { noTopLevelText } from "./rules/no-top-level-text.ts";
import { sqlNeedsUserId } from "./rules/sql-needs-user-id.ts";
import { sqlOnlyInIo } from "./rules/sql-only-in-io.ts";
import { workerLayers } from "./rules/worker-layers.ts";
import { coreNoThrow } from "./rules/core-no-throw.ts";
import { corePurity } from "./rules/core-purity.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });
const CLIENT = "/app/src/client/pages/X.tsx";
const WORKER = "/app/src/worker/http/x.ts";
const IO = "/app/src/worker/io/x.ts";
const DOMAIN = "/app/src/worker/domain/x.ts";
const USECASE = "/app/src/worker/usecases/x.ts";
const PORTS = "/app/src/worker/ports/x.ts";
const WIRING = "/app/src/worker/wiring/x.ts";
const INDEX = "/app/src/worker/index.ts";
const SHARED = "/app/src/shared/x.ts";
// どの規則も、メッセージは「何の代わりに何を使うか」を日本語で言う
const says = (text: string) => [{ message: new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }] as never;

tester.run("no-direct-network", noDirectNetwork as never, {
  valid: [
    { code: "import { api } from '../lib/api'; api.places();", filename: CLIENT },
    { code: "const x = { fetch: 1 }; x.fetch;", filename: CLIENT },
    { code: "queryClient.fetchQuery({ queryKey: [] });", filename: CLIENT },
  ],
  invalid: [
    { code: "fetch('/api/x');", filename: CLIENT, errors: says("lib/api.ts") },
    { code: "window.fetch('/api/x');", filename: CLIENT, errors: 1 },
    { code: "globalThis.fetch('/api/x');", filename: CLIENT, errors: 1 },
    { code: "const x = new XMLHttpRequest();", filename: CLIENT, errors: 1 },
    { code: "new WebSocket('wss://x');", filename: CLIENT, errors: 1 },
    { code: "navigator.sendBeacon('/x', '');", filename: CLIENT, errors: 1 },
  ],
});

tester.run("no-direct-storage", noDirectStorage as never, {
  valid: [
    { code: "import { store } from '../lib/device'; store.get('k');", filename: CLIENT },
    { code: "const o = { localStorage: 1 }; o.localStorage;", filename: CLIENT },
    { code: "type T = { localStorage: string };", filename: CLIENT },
    { code: "const c = document.title;", filename: CLIENT },
  ],
  invalid: [
    { code: "localStorage.getItem('k');", filename: CLIENT, errors: says("lib/device.ts") },
    { code: "Object.keys(localStorage);", filename: CLIENT, errors: 1 },
    { code: "window.localStorage.setItem('k', 'v');", filename: CLIENT, errors: 1 },
    { code: "sessionStorage.clear();", filename: CLIENT, errors: 1 },
    { code: "indexedDB.open('x');", filename: CLIENT, errors: 1 },
    { code: "document.cookie = 'a=1';", filename: CLIENT, errors: 1 },
  ],
});

tester.run("no-direct-navigation", noDirectNavigation as never, {
  valid: [
    { code: "import { navigate } from '../lib/nav'; navigate('/');", filename: CLIENT },
    { code: "const pushed = history.state?.pushed; const p = location.pathname;", filename: CLIENT },
    { code: "const u = new URL('x', location.href);", filename: CLIENT },
    { code: "stack.back();", filename: CLIENT },
    { code: "location.reload();", filename: CLIENT },
  ],
  invalid: [
    { code: "history.pushState({}, '', '/x');", filename: CLIENT, errors: says("lib/nav.ts") },
    { code: "history.back();", filename: CLIENT, errors: 1 },
    { code: "window.history.replaceState(null, '', '/');", filename: CLIENT, errors: 1 },
    { code: "location.href = '/x';", filename: CLIENT, errors: 1 },
    { code: "window.location.assign('/x');", filename: CLIENT, errors: 1 },
    { code: "window.open('/x');", filename: CLIENT, errors: 1 },
  ],
});

tester.run("layer-imports", layerImports as never, {
  valid: [
    { code: "import { x } from '../lib/x';", filename: CLIENT },
    { code: "import type { Place } from '../../shared/types';", filename: CLIENT },
    { code: "import { Hono } from 'hono';", filename: WORKER },
    { code: "import type { Place } from '../shared/types';", filename: WORKER },
    { code: "import { x } from '../../scripts/x';", filename: "/app/scripts/a.test.ts" },
  ],
  invalid: [
    { code: "import { x } from '../../worker/places';", filename: CLIENT, errors: says("src/shared/") },
    { code: "import type { T } from '../../worker/places';", filename: CLIENT, errors: 1 },
    { code: "export * from '../../worker/places';", filename: CLIENT, errors: 1 },
    { code: "const m = import('../../worker/places');", filename: CLIENT, errors: 1 },
    { code: "import { Hono } from 'hono';", filename: CLIENT, errors: 1 },
    { code: "import { x } from '../client/lib/nav';", filename: "/app/src/worker/x.ts", errors: 1 },
    { code: "import { useState } from 'react';", filename: WORKER, errors: 1 },
    { code: "import { x } from '../worker/x';", filename: SHARED, errors: 1 },
  ],
});

const prepare = (sql: string) => `db.prepare(${sql}).bind(1).run();`;
tester.run("sql-needs-user-id", sqlNeedsUserId as never, {
  valid: [
    { code: prepare('"SELECT * FROM places WHERE id = ? AND user_id = ?"'), filename: IO },
    { code: prepare("`UPDATE lists SET name = ? WHERE id = ? AND user_id = ?`"), filename: IO },
    { code: "const BASE = 'SELECT * FROM places p';" + prepare("`${BASE} WHERE p.user_id = ?`"), filename: IO },
    { code: "const SQL = 'SELECT * FROM places WHERE user_id = ?';" + prepare("SQL"), filename: IO },
    { code: prepare('"DELETE FROM list_places WHERE list_id = ?"'), filename: IO },
    { code: prepare('"SELECT * FROM photos WHERE place_id = ?"'), filename: IO },
    { code: prepare('"SELECT * FROM sessions WHERE token_hash = ?"'), filename: IO },
    { code: prepare("dynamicSql"), filename: IO },
    { code: "import { INSERT } from './p';" + prepare("`${INSERT} WHERE (SELECT COUNT(*) FROM places WHERE question_id = ?) < ?`"), filename: IO },
  ],
  invalid: [
    { code: prepare('"SELECT * FROM places WHERE id = ?"'), filename: IO, errors: says("user_id") },
    { code: prepare("`UPDATE lists SET name = ? WHERE id = ?`"), filename: IO, errors: 1 },
    { code: prepare('"DELETE FROM friends WHERE id = ?"'), filename: IO, errors: 1 },
    { code: prepare('"INSERT INTO questions (id, body) VALUES (?, ?)"'), filename: IO, errors: 1 },
    { code: prepare('"SELECT 1 FROM lists l JOIN places p ON p.id = l.id"'), filename: IO, errors: 1 },
    { code: "const BASE = 'SELECT * FROM places p';" + prepare("`${BASE} WHERE p.id = ?`"), filename: IO, errors: 1 },
    { code: prepare("'UPDATE places SET ' + sets + ' WHERE id = ?'"), filename: IO, errors: 1 },
  ],
});

tester.run("disable-needs-reason", disableNeedsReason as never, {
  valid: [
    { code: "// eslint-disable-next-line react/exhaustive-deps -- 開いた1回だけ動かす\nfoo();", filename: CLIENT },
    { code: "/* oxlint-disable-next-line no-console -- 起動時の診断 */\nfoo();", filename: CLIENT },
    { code: "// これは普通のコメント。disable という語を含んでもよい\nfoo();", filename: CLIENT },
  ],
  invalid: [
    { code: "// eslint-disable-next-line react/exhaustive-deps\nfoo();", filename: CLIENT, errors: says("理由") },
    { code: "// eslint-disable-next-line react/exhaustive-deps --\nfoo();", filename: CLIENT, errors: 1 },
    { code: "// eslint-disable-next-line\nfoo();", filename: CLIENT, errors: says("規則の名前") },
    { code: "/* eslint-disable */\nfoo();", filename: CLIENT, errors: 1 },
    { code: "foo(); // oxlint-disable-line no-console", filename: CLIENT, errors: 1 },
  ],
});

const sql = (text: string) => `db.prepare("${text}");`;
tester.run("sql-only-in-io", sqlOnlyInIo as never, {
  valid: [
    { code: sql("SELECT * FROM places WHERE user_id = ?"), filename: IO },
    { code: "const msg = '場所を選んでください'; ports.places.find(userId, id);", filename: USECASE },
    { code: "const s = `${a} から ${b} へ`; const note = 'update the list';", filename: DOMAIN },
    { code: "regex.exec(x);", filename: WORKER },
  ],
  invalid: [
    { code: "db.prepare(q);", filename: USECASE, errors: says("io/") },
    { code: "c.env.DB.prepare(q).first();", filename: WORKER, errors: 1 },
    { code: "const q = 'SELECT id FROM places WHERE id = ?';", filename: USECASE, errors: 1 },
    { code: "const q = `DELETE FROM friends WHERE id = ${id}`;", filename: WORKER, errors: 1 },
    { code: "const q = 'INSERT OR IGNORE INTO users (id) VALUES (?)';", filename: DOMAIN, errors: 1 },
    { code: "const q = 'UPDATE lists SET name = ?';", filename: INDEX, errors: 1 },
  ],
});

tester.run("worker-layers", workerLayers as never, {
  valid: [
    { code: "import type { Place } from '../../shared/types'; import { x } from './y'; import { z } from '../domain/place';", filename: DOMAIN },
    { code: "import { x } from '../domain/place'; import type { Ports } from '../ports/x'; import { y } from '../../shared/region';", filename: USECASE },
    { code: "import type { Place } from '../domain/place'; import type { Env } from '../../shared/types';", filename: PORTS },
    { code: "import { x } from '../usecases/a'; import { Hono } from 'hono'; import { d } from '../domain/p';", filename: WORKER },
    { code: "import { Hono } from 'hono'; import type { Ports } from '../ports/x'; import { d } from '../domain/p';", filename: IO },
    { code: "import { io } from './io/d1'; import { http } from './http/app'; import { u } from './usecases/a';", filename: INDEX },
    { code: "const a = 1;", filename: "/app/src/worker/index.ts" },
    { code: "const a = 1;", filename: "/app/src/worker/index.test.ts" },
    { code: "const a = 1;", filename: "/app/src/worker/ports/places.ts" },
    { code: "import { d } from './io/d1'; import { h } from './http/a'; import { u } from './usecases/a'; import type { P } from './ports/p';", filename: INDEX },
    { code: "import { d } from '../io/d1'; import { h } from '../http/a'; import { u } from '../usecases/a'; import type { O } from './outside';", filename: WIRING },
    { code: "import { wireBook } from './wiring/book';", filename: INDEX },
    { code: "const a = 1;", filename: "/app/src/client/x.ts" },
  ],
  invalid: [
    { code: "import { x } from '../io/d1';", filename: USECASE, errors: says("IO は引数") },
    { code: "import { x } from '../http/app';", filename: USECASE, errors: 1 },
    { code: "import { x } from '../usecases/a';", filename: DOMAIN, errors: 1 },
    { code: "import { x } from '../ports';", filename: DOMAIN, errors: 1 },
    { code: "import { Hono } from 'hono';", filename: DOMAIN, errors: 1 },
    { code: "import { Hono } from 'hono';", filename: PORTS, errors: 1 },
    { code: "import { x } from '../usecases/a';", filename: IO, errors: 1 },
    { code: "import { x } from '../http/app';", filename: IO, errors: 1 },
    { code: "import { x } from '../io/d1';", filename: WORKER, errors: says("wiring/ だけ") },
    { code: "import { w } from '../wiring/x';", filename: WORKER, errors: 1 },
    { code: "import { w } from '../wiring/x';", filename: USECASE, errors: 1 },
    { code: "import { w } from '../wiring/x';", filename: IO, errors: 1 },
    { code: "import { x } from '../index';", filename: WIRING, errors: 1 },
    { code: "import { x } from '../io/d1';", filename: PORTS, errors: 1 },
    { code: "const a = 1;", filename: "/app/src/worker/ports.ts", errors: says("直下") },
    { code: "const a = 1;", filename: "/app/src/worker/lists.test.ts", errors: says("直下") },
    { code: "import { n } from './io/system';", filename: "/app/src/worker/http.ts", errors: says("直下") },
    { code: "import { x } from '../index';", filename: WORKER, errors: 1 },
    { code: "export * from '../io/d1';", filename: USECASE, errors: 1 },
    { code: "const m = import('../io/d1');", filename: USECASE, errors: 1 },
    { code: "import { Hono } from 'hono';", filename: "/app/src/worker/usecases/x.ts", errors: 1 },
    { code: "const a = 1;", filename: "/app/src/worker/places.ts", errors: says("直下") },
  ],
});

tester.run("core-purity", corePurity as never, {
  valid: [
    { code: "const d = new Date(iso); const t = clock.now(); const id = ids.next();", filename: USECASE },
    { code: "const d = new Date(0);", filename: DOMAIN },
    { code: "const n = Date.parse(x); const m = Math.max(1, 2); const r = obj.random();", filename: DOMAIN },
    { code: "logger.error(e); const e = error.console;", filename: USECASE },
  ],
  invalid: [
    { code: "Date.now();", filename: DOMAIN, errors: says("clock") },
    { code: "new Date();", filename: USECASE, errors: 1 },
    { code: "Math.random();", filename: USECASE, errors: says("ids") },
    { code: "crypto.randomUUID();", filename: DOMAIN, errors: 1 },
    { code: "crypto.getRandomValues(new Uint8Array(8));", filename: DOMAIN, errors: 1 },
    { code: "globalThis.crypto.randomUUID();", filename: DOMAIN, errors: 1 },
    { code: "fetch('https://x');", filename: USECASE, errors: says("通信") },
    { code: "console.log(1);", filename: USECASE, errors: says("logger") },
    { code: "console.error(e);", filename: DOMAIN, errors: 1 },
  ],
});

tester.run("core-no-throw", coreNoThrow as never, {
  valid: [
    { code: "function f(x: number) { return x > 0 ? { ok: true, value: x } : { ok: false, error: 'bad' }; }", filename: USECASE },
    { code: "const g = () => Promise.reject(new Error('x'));", filename: DOMAIN },
    { code: "if (import.meta.vitest) { const make = (ok: boolean) => { if (!ok) throw new Error('x'); }; }", filename: DOMAIN },
  ],
  invalid: [
    { code: "function f() { throw new Error('x'); }", filename: USECASE, errors: says("Result") },
    { code: "function f() { throw badRequest('x'); }", filename: DOMAIN, errors: 1 },
    { code: "if (import.meta.vitest) {} else { throw new Error('x'); }", filename: DOMAIN, errors: 1 },
    { code: "if (import.meta.env) { throw new Error('x'); }", filename: DOMAIN, errors: 1 },
  ],
});

tester.run("no-test-file-in-domain", noTestFileInDomain as never, {
  valid: [
    { code: "export const x = 1;", filename: DOMAIN },
    { code: "export const x = 1;", filename: "/app/src/worker/usecases/x.test.ts" },
    { code: "export const x = 1;", filename: "/app/src/shared/x.test.ts" },
  ],
  invalid: [
    { code: "export const x = 1;", filename: "/app/src/worker/domain/x.test.ts", errors: says("import.meta.vitest") },
    { code: "export const x = 1;", filename: "/app/src/worker/domain/deep/x.test.ts", errors: 1 },
  ],
});

const INSOURCE = "if (import.meta.vitest) { const { it } = import.meta.vitest; }";
tester.run("no-insource-test", noInsourceTest as never, {
  valid: [
    { code: INSOURCE, filename: DOMAIN },
    { code: INSOURCE, filename: SHARED },
    { code: INSOURCE, filename: "/app/src/client/lib/x.ts" },
    { code: "const url = import.meta.url;", filename: IO },
  ],
  invalid: [
    { code: INSOURCE, filename: USECASE, errors: 2 },
    { code: INSOURCE, filename: IO, errors: 2 },
    { code: INSOURCE, filename: WORKER, errors: 2 },
    { code: "import.meta.vitest;", filename: CLIENT, errors: says(".test.ts") },
    { code: 'import.meta["vitest"];', filename: CLIENT, errors: 1 },
    { code: INSOURCE, filename: "/app/src/client/owner/formModel.ts", errors: 2 },
    { code: INSOURCE, filename: "/app/src/worker/lists.ts", errors: 2 },
    { code: INSOURCE, filename: WIRING, errors: 2 },
    { code: INSOURCE, filename: PORTS, errors: 2 },
    { code: INSOURCE, filename: "/app/src/client/lib/x.tsx", errors: 2 },
    { code: INSOURCE, filename: "/app/lint/rules/x.ts", errors: 2 },
  ],
});

const TEST = "/app/src/worker/x.test.ts";
tester.run("no-skip-only", noSkipOnly as never, {
  valid: [
    { code: "describe('a', () => { it('b', () => {}); it.each([1])('c', () => {}); });", filename: TEST },
    { code: "queue.skip(); page.only;", filename: TEST },
    { code: "it('a', { timeout: 10 }, () => {}); it('b', { skip: false }, () => {});", filename: TEST },
  ],
  invalid: [
    { code: "it.skip('a', () => {});", filename: TEST, errors: says(".skip") },
    { code: "describe.only('a', () => {});", filename: TEST, errors: says(".only") },
    { code: "test.each([1]).only('a', () => {});", filename: TEST, errors: 1 },
    { code: "it.concurrent.skip('a', () => {});", filename: TEST, errors: 1 },
    { code: "it.skip.each([1])('a', () => {});", filename: TEST, errors: 1 },
    { code: "it('a', { only: true }, () => {});", filename: TEST, errors: 1 },
    { code: "if (import.meta.vitest) { const { it } = import.meta.vitest; it.only('a', () => {}); }", filename: DOMAIN, errors: 1 },
  ],
});

tester.run("no-japanese-text", noJapaneseText as never, {
  valid: [
    { code: "const x = <b aria-label={t.close}>{t.save}</b>; // 閉じるボタン", filename: CLIENT },
    { code: "const kana = /[ァ-ヶ]/g; const s = 'Save · 1–2 “ok”';", filename: CLIENT },
    { code: "const x = <b>{/* 説明 */}📍 … </b>;", filename: CLIENT },
    { code: "if (import.meta.vitest) { const name = '渋谷'; }", filename: "/app/src/client/lib/x.ts" },
  ],
  invalid: [
    { code: "toast('保存しました');", filename: CLIENT, errors: says("i18n/ja.ts") },
    { code: "const x = <b>閉じる</b>;", filename: CLIENT, errors: 1 },
    { code: "const x = <b aria-label=\"カフェ\" />;", filename: CLIENT, errors: 1 },
    { code: "const s = `${name}さん`;", filename: CLIENT, errors: 1 },
    { code: "const s = parts.join('・');", filename: CLIENT, errors: 1 },
    { code: "const s = '？';", filename: CLIENT, errors: 1 },
  ],
});

const I18N = "import { t } from '../i18n'; ";
tester.run("no-top-level-text", noTopLevelText as never, {
  valid: [
    { code: I18N + "const label = () => t.close;", filename: CLIENT },
    { code: I18N + "function X() { return <b>{t.close}</b>; }", filename: CLIENT },
    { code: "const t = { close: 1 }; const x = t.close;", filename: CLIENT },
    { code: I18N + "const x = { t: 1 }; const y = x.t;", filename: CLIENT },
  ],
  invalid: [
    { code: I18N + "const LABEL = t.close;", filename: CLIENT, errors: says("関数の中") },
    { code: I18N + "const OPTIONS = [{ label: t.close }];", filename: CLIENT, errors: 1 },
    { code: I18N + "const { close } = t;", filename: CLIENT, errors: 1 },
  ],
});
