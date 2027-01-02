// 一度だけ使う。小さな版（small_r2_key）が無い写真に、ローカルの D1 / R2 の上で小さな版を作る。何度実行しても同じ（あるものには触らない）。
// 元の写真を R2 から取り、sips で縮め（seed/small.ts）、R2 に置いてから DB に書く（途中で失敗しても、中身の無い行はできない）
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { stateDir } from "../data-dir.ts";
import { makeSmall } from "../seed/small.ts";

const root = path.resolve(import.meta.dirname, "..");
const wrangler = path.join(root, "node_modules/.bin/wrangler");
const bucket = "osusume-cho-photos";
const persist = ["--persist-to", stateDir()];

const run = (args: string[]) => execFileSync(wrangler, args, { cwd: root, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" });
const d1 = (sql: string) => run(["d1", "execute", "DB", "--local", ...persist, "--json", "--command", sql]);
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

const out = d1("SELECT id, r2_key FROM photos WHERE small_r2_key IS NULL ORDER BY id");
const todo = (JSON.parse(out.slice(out.indexOf("["))) as { results: { id: string; r2_key: string }[] }[]).flatMap((r) => r.results);

const work = mkdtempSync(path.join(tmpdir(), "osusume-small-"));
let made = 0;
try {
  for (const { id, r2_key } of todo) {
    const from = path.join(work, "full.jpg");
    const to = path.join(work, "small.jpg");
    run(["r2", "object", "get", `${bucket}/${r2_key}`, "--file", from, "--local", ...persist]);
    makeSmall(from, to);
    if (readFileSync(to).length > 300 * 1024) throw new Error(`小さな版が300KBを超えました: ${r2_key}`);
    // サーバーの smallKeyOf（src/worker/domain/photo.ts）と同じ決め方
    const key = r2_key.replace(/(\.jpg)?$/, "-s.jpg");
    run(["r2", "object", "put", `${bucket}/${key}`, "--file", to, "--content-type", "image/jpeg", "--local", ...persist]);
    d1(`UPDATE photos SET small_r2_key = ${quote(key)}, small_bytes = ${statSync(to).size} WHERE id = ${quote(id)} AND small_r2_key IS NULL`);
    made++;
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`小さな版を ${made} 枚作りました（すでにあるものには触っていません）`);
