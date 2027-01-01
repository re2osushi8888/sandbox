import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const wrangler = path.join(root, "node_modules/.bin/wrangler");
let dir: string;

// 持ち主のデータには触らないように、置き場はいつも一時フォルダにする
const env = () => ({ ...process.env, OSUSUME_DATA_DIR: path.join(dir, "data"), OSUSUME_DEV_PORT: "1", WRANGLER_LOG_PATH: path.join(dir, "logs"), WRANGLER_SEND_METRICS: "false" });
const data = (...args: string[]) => execFileSync("node", ["scripts/data.ts", ...args], { cwd: root, env: env(), stdio: "pipe" });
const d1 = (...args: string[]) => execFileSync(wrangler, ["d1", ...args, "--local", "--persist-to", path.join(dir, "data", "state")], { cwd: root, env: env(), stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
const select = (sql: string) => {
  const out = d1("execute", "DB", "--json", "--command", sql);
  return (JSON.parse(out.slice(out.indexOf("["))) as { results: Record<string, unknown>[] }[])[0]!.results;
};
const hasSmallColumn = () => select("SELECT name FROM pragma_table_info('photos')").some((c) => c.name === "small_r2_key");
const backups = () => readdirSync(path.join(dir, "data", "backups"));

/** 小さな版の列（0006）が入る前の帳面を作る */
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "osusume-data-"));
  const old = path.join(dir, "old");
  mkdirSync(path.join(old, "migrations"), { recursive: true });
  for (const file of readdirSync(path.join(root, "migrations"))) {
    if (file < "0006") cpSync(path.join(root, "migrations", file), path.join(old, "migrations", file));
  }
  const config = { ...(JSON.parse(readFileSync(path.join(root, "wrangler.jsonc"), "utf8")) as object), main: undefined, assets: undefined, $schema: undefined };
  writeFileSync(path.join(old, "wrangler.json"), JSON.stringify(config));
  d1("migrations", "apply", "DB", "--config", path.join(old, "wrangler.json"));
  select("INSERT INTO users (id, created_at) VALUES ('owner', '2026-01-01T00:00:00.000Z'); INSERT INTO lists (id, name, created_at, user_id) VALUES ('kept', '残る', '2026-01-01T00:00:00.000Z', 'owner')");
}, 60_000);
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("scripts/data.ts", () => {
  it("restore は、古いバックアップにマイグレーションを適用する", () => {
    data("backup");
    const [old] = backups();
    data("migrate");
    data("restore", old!);
    expect(hasSmallColumn()).toBe(true);
    expect(select("SELECT id FROM lists")).toEqual([{ id: "kept" }]);
  }, 60_000);

  it("migrate は、適用するものがあるときだけ、バックアップを取ってから適用する", () => {
    expect(hasSmallColumn()).toBe(false);
    data("migrate");
    expect(hasSmallColumn()).toBe(true);
    expect(backups()).toEqual([expect.stringMatching(/-before-migrate$/)]);
    data("migrate");
    expect(backups()).toHaveLength(1);
  }, 60_000);
});
