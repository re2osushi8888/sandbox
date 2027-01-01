// ローカルの D1 / R2 の持ち運び。使い方は mise.toml のタスクを参照
//   prepare   置き場を作り、worktree の中に残った古い状態があれば移す
//   backup    backups/<日時>/ へコピーする
//   migrate   まだ適用していないマイグレーションがあれば、backup を取ってから適用する
//   restore   backups の中の 1 つで state/ を置き換え、マイグレーションを適用する（開発サーバーを止めてから）
//   reset     backup を取ってから state/ だけを消す
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { assertSafeDir, backupsDir, dataDir, stateDir } from "../data-dir.ts";

const root = path.resolve(import.meta.dirname, "..");
// 差し替えるのはテストだけ（持ち主の開発サーバーが動いていても、復元を試せるように）
const PORT = Number(process.env.OSUSUME_DEV_PORT ?? 5173);
const V3 = "v3";

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const sqlite = (db: string, ...args: string[]) => execFileSync("sqlite3", [db, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
// 確かめるのは動いていないコピーだけ。immutable で開けば、-wal / -shm を作らずに読める
const rows = <T>(db: string, sql: string): T[] => {
  const out = execFileSync("sqlite3", ["-json", `${pathToFileURL(db).href}?immutable=1`, sql], { encoding: "utf8" }).trim();
  return out ? (JSON.parse(out) as T[]) : [];
};

/** rm -rf は、この関数を通ったパスにだけ使う。データの置き場の直下で、決まった名前のものだけ */
function removeInside(target: string) {
  const base = assertSafeDir(dataDir());
  const resolved = path.resolve(target);
  const rel = path.relative(base, resolved);
  const first = rel.split(path.sep)[0] ?? "";
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || !["state", "state.restoring", "backups"].includes(first) || (first === "backups" && rel === "backups")) {
    fail(`安全のため消しません: ${resolved}`);
  }
  if (existsSync(resolved) && lstatSync(resolved).isSymbolicLink()) fail(`リンクは消しません: ${resolved}`);
  rmSync(resolved, { recursive: true, force: true });
}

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

async function requireStopped(what: string) {
  if (await serverIsUp()) fail(`${what}は、開発サーバー（ポート ${PORT}）を止めてから実行してください`);
}

const isMeta = (file: string) => path.basename(file) === "metadata.sqlite";

/** D1 の本体の sqlite と、R2 の本体の sqlite / 中身のファイルを探す */
function layout(v3: string) {
  const d1Dir = path.join(v3, "d1", "miniflare-D1DatabaseObject");
  const r2Dir = path.join(v3, "r2", "miniflare-R2BucketObject");
  const dbs = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite").map((f) => path.join(dir, f)) : []);
  const buckets = existsSync(path.join(v3, "r2")) ? readdirSync(path.join(v3, "r2")).filter((d) => !d.startsWith("miniflare-")) : [];
  return { d1: dbs(d1Dir), r2: dbs(r2Dir), buckets, r2Root: path.join(v3, "r2") };
}

/** 行があるのに中身が無い、を探す。D1 の写真 → R2 の物 → 中身のファイル、の順に確かめる。問題の一覧を返す */
function verify(v3: string): string[] {
  const problems: string[] = [];
  const l = layout(v3);
  for (const db of [...l.d1, ...l.r2]) {
    const result = rows<{ integrity_check: string }>(db, "PRAGMA integrity_check")[0]?.integrity_check;
    if (result !== "ok") problems.push(`${db}: ${result}`);
  }
  const keys = new Set<string>();
  for (const db of l.r2) {
    for (const o of rows<{ key: string; blob_id: string | null }>(db, "SELECT key, blob_id FROM _mf_objects")) {
      keys.add(o.key);
      if (o.blob_id && !l.buckets.some((b) => existsSync(path.join(l.r2Root, b, "blobs", o.blob_id!)))) problems.push(`R2 の中身が無い: ${o.key}`);
    }
  }
  for (const db of l.d1) {
    // 小さな版の列（0006）が無い古いバックアップも確かめられるようにする
    const hasSmall = rows<{ name: string }>(db, "SELECT name FROM pragma_table_info('photos')").some((c) => c.name === "small_r2_key");
    const photos = rows<{ r2_key: string; small_r2_key: string | null }>(db, `SELECT r2_key, ${hasSmall ? "small_r2_key" : "NULL AS small_r2_key"} FROM photos`);
    for (const p of photos) {
      if (!keys.has(p.r2_key)) problems.push(`写真の行に対応する R2 の物が無い: ${p.r2_key}`);
      if (p.small_r2_key && !keys.has(p.small_r2_key)) problems.push(`写真の行に対応する小さな版の R2 の物が無い: ${p.small_r2_key}`);
    }
  }
  return problems;
}

/**
 * src(v3) から dest へ。D1 → R2 の台帳 → R2 の中身の順に写す。写真は R2 に置いてから D1 に行を書くので、
 * 先に D1 を取ると、取った行の物は必ずあとから取る R2 に入っている。動いている最中でも壊れた状態は写さない
 */
function copyState(src: string, dest: string) {
  mkdirSync(dest, { recursive: true });
  const backupSqlite = (from: string, to: string) => {
    mkdirSync(path.dirname(to), { recursive: true });
    sqlite(from, `.backup '${to}'`);
  };
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const copyTree = (name: string, phase: "db" | "files") => {
    const from = path.join(src, name);
    if (!existsSync(from)) return;
    for (const file of walk(from)) {
      const to = path.join(dest, path.relative(src, file));
      if (/\.sqlite$/.test(file)) {
        if (phase === "db") backupSqlite(file, to);
      } else if (!/\.sqlite-(wal|shm)$/.test(file) && phase === "files") {
        mkdirSync(path.dirname(to), { recursive: true });
        cpSync(file, to);
      }
    }
  };
  copyTree("d1", "db");
  copyTree("d1", "files");
  copyTree("r2", "db");
  copyTree("r2", "files");
}

const stamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

/** 取れたら置き場所を返す。取れる状態でなければ null（まだ何も無い） */
function backup(suffix = ""): string | null {
  const v3 = path.join(stateDir(), V3);
  if (!existsSync(path.join(v3, "d1"))) return null;
  // 同じ秒に 2 回取っても、前のバックアップを上書きしない
  let dest = path.join(backupsDir(), stamp() + suffix);
  for (let n = 2; existsSync(dest); n++) dest = path.join(backupsDir(), `${stamp()}${suffix}-${n}`);
  for (let attempt = 1; attempt <= 3; attempt++) {
    removeInside(dest); // 前の試行で残った分だけ
    copyState(v3, dest);
    const problems = verify(dest);
    if (problems.length === 0) return dest;
    console.error(`バックアップの確認で問題がありました（${attempt}/3）: ${problems.slice(0, 3).join(" / ")}`);
  }
  removeInside(dest);
  return fail("バックアップを確実に取れませんでした。開発サーバーを止めてからもう一度実行してください");
}

/** 適用した記録を読んで、どれかの D1 に足りないマイグレーションがあるか。wrangler を起こさないので、すぐ終わる */
function migrationState(v3: string): { pending: boolean; hasData: boolean } {
  const names = readdirSync(path.join(root, "migrations")).filter((f) => f.endsWith(".sql"));
  // 動いている最中かもしれないので、immutable では開かない
  const query = (db: string, sql: string) => sqlite(db, sql).split("\n").filter(Boolean);
  const applied = layout(v3).d1.map((db) => (query(db, "SELECT name FROM sqlite_master WHERE name = 'd1_migrations'").length ? query(db, "SELECT name FROM d1_migrations") : []));
  return {
    pending: applied.length === 0 || applied.some((done) => names.some((name) => !done.includes(name))),
    hasData: applied.some((done) => done.length > 0),
  };
}

// 標準入力を渡さないので、wrangler は確認を聞かずに適用する
const applyMigrations = (persistTo: string) =>
  execFileSync(path.join(root, "node_modules/.bin/wrangler"), ["d1", "migrations", "apply", "DB", "--local", "--persist-to", persistTo], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });

async function prepare() {
  mkdirSync(stateDir(), { recursive: true });
  const legacy = path.join(root, ".wrangler", "state");
  const legacyV3 = path.join(legacy, V3);
  if (!existsSync(path.join(legacyV3, "d1"))) return;
  if (existsSync(path.join(stateDir(), V3, "d1"))) {
    console.warn(`古い状態が ${legacy} に残っています。いまは ${stateDir()} を使っています（古い方は使われません）`);
    return;
  }
  await requireStopped("データの移動");
  copyState(legacyV3, path.join(stateDir(), V3));
  const problems = verify(path.join(stateDir(), V3));
  if (problems.length > 0) {
    removeInside(path.join(stateDir(), V3));
    fail(`古い状態を移せませんでした（元は消していません）: ${problems.slice(0, 3).join(" / ")}`);
  }
  renameSync(legacy, `${legacy}.moved-to-app-support`);
  console.log(`以前の状態を ${stateDir()} へ移しました（元は ${legacy}.moved-to-app-support に残してあります）`);
}

const [, , command, arg] = process.argv;

if (command === "prepare") {
  await prepare();
} else if (command === "backup") {
  const dest = backup();
  if (!dest) fail(`バックアップするデータがありません（${path.join(stateDir(), V3, "d1")} が無い）`);
  console.log(`バックアップしました: ${dest}`);
} else if (command === "migrate") {
  const { pending, hasData } = migrationState(path.join(stateDir(), V3));
  if (pending) {
    const dest = hasData ? backup("-before-migrate") : null;
    if (dest) console.log(`マイグレーションの前にバックアップしました: ${dest}`);
    applyMigrations(stateDir());
  }
} else if (command === "restore") {
  if (!arg) fail("使い方: mise run restore <バックアップのフォルダ>");
  await requireStopped("復元");
  const folder = path.isAbsolute(arg!) ? arg! : existsSync(arg!) ? path.resolve(arg!) : path.join(backupsDir(), arg!);
  if (!existsSync(path.join(folder, "d1")) || !statSync(folder).isDirectory()) fail(`バックアップではありません（d1/ が無い）: ${folder}`);
  const bad = verify(folder);
  if (bad.length > 0) fail(`このバックアップは壊れています: ${bad.slice(0, 3).join(" / ")}`);
  const safety = backup("-before-restore");
  if (safety) console.log(`いまの状態を先に退避しました: ${safety}`);
  const staging = path.join(dataDir(), "state.restoring");
  removeInside(staging);
  copyState(folder, path.join(staging, V3));
  // 古いバックアップには、いまのコードが使う列が無いことがある。置き換える前に適用するので、失敗してもいまの状態は残る
  try {
    if (migrationState(path.join(staging, V3)).pending) applyMigrations(staging);
  } catch {
    removeInside(staging);
    fail("復元したデータにマイグレーションを適用できませんでした（いまの状態はそのままです）");
  }
  const after = verify(path.join(staging, V3));
  if (after.length > 0) {
    removeInside(staging);
    fail(`復元の確認に失敗しました（いまの状態はそのままです）: ${after.slice(0, 3).join(" / ")}`);
  }
  removeInside(stateDir());
  renameSync(staging, stateDir());
  console.log(`復元しました: ${folder} → ${stateDir()}`);
} else if (command === "reset") {
  await requireStopped("リセット");
  const dest = backup("-before-reset");
  console.log(dest ? `消す前にバックアップしました: ${dest}` : "バックアップするデータはありませんでした");
  removeInside(stateDir());
  mkdirSync(stateDir(), { recursive: true });
  console.log(`${stateDir()} を空にしました（backups/ はそのままです）`);
} else {
  fail("使い方: node scripts/data.ts prepare | backup | migrate | restore <フォルダ> | reset");
}
