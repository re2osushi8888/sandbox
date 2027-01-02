// ローカルの D1 / R2 の持ち運び。使い方は mise.toml のタスクを参照
//   prepare   置き場を作り、worktree の中に残った古い状態があれば移す
//   backup    backups/<日時>/ へコピーする
//   migrate   まだ適用していないマイグレーションがあれば、backup を取ってから適用する
//   restore   backups の中の 1 つで state/ を置き換え、マイグレーションを適用する（開発サーバーを止めてから）
//   reset     backup を取ってから state/ だけを消す
// 判断と手順は data-core.ts。ここは本物のファイル・sqlite3・wrangler につなぐだけ
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { assertSafeDir, backupsDir, dataDir, stateDir } from "../data-dir.ts";
import { type DataIO, Refusal, runData, type StateFacts } from "./data-core.ts";

const root = path.resolve(import.meta.dirname, "..");
// 差し替えるのはテストだけ（持ち主の開発サーバーが動いていても、復元を試せるように）
const PORT = Number(process.env.OSUSUME_DEV_PORT ?? 5173);

const sqlite = (db: string, ...args: string[]) => execFileSync("sqlite3", [db, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
// 確かめるのは動いていないコピーだけ。immutable で開けば、-wal / -shm を作らずに読める
const rows = <T>(db: string, sql: string): T[] => {
  const out = execFileSync("sqlite3", ["-json", `${pathToFileURL(db).href}?immutable=1`, sql], { encoding: "utf8" }).trim();
  return out ? (JSON.parse(out) as T[]) : [];
};

function serverIsUp(): Promise<boolean> {
  const probe = (host: string) =>
    new Promise<boolean>((resolve) => {
      const socket = net.connect({ port: PORT, host });
      socket.once("connect", () => (socket.destroy(), resolve(true)));
      socket.once("error", () => resolve(false));
      socket.setTimeout(800, () => (socket.destroy(), resolve(false)));
    });
  return Promise.all([probe("127.0.0.1"), probe("::1")]).then(([a, b]) => a || b);
}

/** D1 の本体の sqlite と、R2 の本体の sqlite / 中身のファイルを探す */
function layout(v3: string) {
  const d1Dir = path.join(v3, "d1", "miniflare-D1DatabaseObject");
  const r2Dir = path.join(v3, "r2", "miniflare-R2BucketObject");
  const dbs = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite").map((f) => path.join(dir, f)) : []);
  const buckets = existsSync(path.join(v3, "r2")) ? readdirSync(path.join(v3, "r2")).filter((d) => !d.startsWith("miniflare-")) : [];
  return { d1: dbs(d1Dir), r2: dbs(r2Dir), buckets, r2Root: path.join(v3, "r2") };
}

/** 確かめる材料を、コピーした状態から読む */
function inspect(v3: string): StateFacts {
  const l = layout(v3);
  const integrity = [...l.d1, ...l.r2].map((db) => ({ db, result: rows<{ integrity_check: string }>(db, "PRAGMA integrity_check")[0]?.integrity_check }));
  const objects = l.r2.flatMap((db) =>
    rows<{ key: string; blob_id: string | null }>(db, "SELECT key, blob_id FROM _mf_objects").map((o) => ({
      key: o.key,
      blobId: o.blob_id,
      blobExists: o.blob_id !== null && l.buckets.some((b) => existsSync(path.join(l.r2Root, b, "blobs", o.blob_id!))),
    })),
  );
  const photos = l.d1.flatMap((db) => {
    // 小さな版の列（0006）が無い古いバックアップも確かめられるようにする
    const hasSmall = rows<{ name: string }>(db, "SELECT name FROM pragma_table_info('photos')").some((c) => c.name === "small_r2_key");
    const found = rows<{ r2_key: string; small_r2_key: string | null }>(db, `SELECT r2_key, ${hasSmall ? "small_r2_key" : "NULL AS small_r2_key"} FROM photos`);
    return found.map((p) => ({ r2Key: p.r2_key, smallKey: p.small_r2_key }));
  });
  return { integrity, objects, photos };
}

const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

// wrangler を起こさないので、すぐ終わる。動いている最中かもしれないので、immutable では開かない
const appliedMigrations = (v3: string) => {
  const query = (db: string, sql: string) => sqlite(db, sql).split("\n").filter(Boolean);
  return layout(v3).d1.map((db) => (query(db, "SELECT name FROM sqlite_master WHERE name = 'd1_migrations'").length ? query(db, "SELECT name FROM d1_migrations") : []));
};

// 標準入力を渡さないので、wrangler は確認を聞かずに適用する
const applyMigrations = (persistTo: string) =>
  void execFileSync(path.join(root, "node_modules/.bin/wrangler"), ["d1", "migrations", "apply", "DB", "--local", "--persist-to", persistTo], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });

const io: DataIO = {
  paths: { state: stateDir(), backups: backupsDir(), data: dataDir(), legacy: path.join(root, ".wrangler", "state"), port: PORT },
  safeBase: () => assertSafeDir(dataDir()),
  exists: existsSync,
  isDirectory: (target) => statSync(target).isDirectory(),
  isSymlink: (target) => lstatSync(target).isSymbolicLink(),
  makeDir: (target) => void mkdirSync(target, { recursive: true }),
  removeTree: (target) => rmSync(target, { recursive: true, force: true }),
  rename: renameSync,
  files: (dir) => (existsSync(dir) ? walk(dir) : []),
  backupSqlite: (from, to) => void sqlite(from, `.backup '${to}'`),
  copyFile: (from, to) => cpSync(from, to),
  inspect,
  migrationNames: () => readdirSync(path.join(root, "migrations")).filter((f) => f.endsWith(".sql")),
  appliedMigrations,
  applyMigrations,
  serverIsUp,
  now: () => new Date(),
  log: (message) => console.log(message),
  warn: (message) => console.warn(message),
};

const [, , command, arg] = process.argv;
try {
  await runData(io, command, arg);
} catch (error) {
  if (!(error instanceof Refusal)) throw error;
  console.error(error.message);
  process.exit(1);
}
