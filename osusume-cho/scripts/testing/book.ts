// smoke テストの置き場。いつも一時フォルダにする（持ち主のデータには触らない）
import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";

const root = path.resolve(import.meta.dirname, "../..");
const exec = promisify(execFile);

export function copyBook(template: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "osusume-smoke-"));
  const state = path.join(dir, "data", "state");
  cpSync(template, state, { recursive: true });
  const env = { ...process.env, OSUSUME_DATA_DIR: path.join(dir, "data"), OSUSUME_DEV_PORT: "1", WRANGLER_LOG_PATH: path.join(dir, "logs"), WRANGLER_SEND_METRICS: "false" };
  const d1 = path.join(state, "v3", "d1", "miniflare-D1DatabaseObject");
  /** 本物の D1 の sqlite を直接読み書きする（wrangler を起こさない） */
  const withDb = <T>(use: (db: DatabaseSync) => T): T => {
    const db = new DatabaseSync(path.join(d1, readdirSync(d1).find((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite")!));
    try {
      return use(db);
    } finally {
      db.close();
    }
  };
  return {
    backups: () => readdirSync(path.join(dir, "data", "backups")),
    script: async (name: string, ...args: string[]) => (await exec("node", [`scripts/${name}.ts`, ...args], { cwd: root, env })).stdout,
    exec: (sql: string) => withDb((db) => db.exec(sql)),
    select: (sql: string) => withDb((db) => db.prepare(sql).all().map((row) => ({ ...row }))),
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}
