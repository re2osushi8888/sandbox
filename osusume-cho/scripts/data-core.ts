// data.ts の判断と手順。ファイル・sqlite・wrangler には触らず、渡された口（DataIO）を使う
import path from "node:path";

/** 理由を画面に出して、失敗で終わる */
export class Refusal extends Error {}
const refuse = (message: string): never => {
  throw new Refusal(message);
};

export const V3 = "v3";

export interface StateFacts {
  integrity: { db: string; result: string | undefined }[];
  /** R2 の台帳の物。blobExists は、中身のファイルがあるか（blobId が無ければ見ない） */
  objects: { key: string; blobId: string | null; blobExists: boolean }[];
  /** D1 の写真の行 */
  photos: { r2Key: string; smallKey: string | null }[];
}

export interface DataIO {
  paths: { state: string; backups: string; data: string; legacy: string; port: number };
  /** 消してよい置き場の根。置き場がおかしければ失敗する */
  safeBase(): string;
  exists(target: string): boolean;
  isDirectory(target: string): boolean;
  isSymlink(target: string): boolean;
  makeDir(target: string): void;
  /** 丸ごと消す。core の remove を通してだけ呼ぶ */
  removeTree(target: string): void;
  rename(from: string, to: string): void;
  /** dir の下のファイル全部（無ければ空） */
  files(dir: string): string[];
  backupSqlite(from: string, to: string): void;
  copyFile(from: string, to: string): void;
  inspect(v3: string): StateFacts;
  migrationNames(): string[];
  /** D1 の本体ごとの、適用済みのマイグレーション */
  appliedMigrations(v3: string): string[][];
  applyMigrations(persistTo: string): void;
  serverIsUp(): Promise<boolean>;
  now(): Date;
  log(message: string): void;
  warn(message: string): void;
}

/** 消してはいけない理由。データの置き場の直下で、決まった名前のものだけ消せる */
export function mayRemove(base: string, target: string): boolean {
  const rel = path.relative(base, path.resolve(target));
  const first = rel.split(path.sep)[0] ?? "";
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel) && ["state", "state.restoring", "backups"].includes(first) && rel !== "backups";
}

function remove(io: DataIO, target: string) {
  const base = io.safeBase();
  const resolved = path.resolve(target);
  if (!mayRemove(base, resolved)) refuse(`安全のため消しません: ${resolved}`);
  if (io.exists(resolved) && io.isSymlink(resolved)) refuse(`リンクは消しません: ${resolved}`);
  io.removeTree(resolved);
}

/** 行があるのに中身が無い、を探す。D1 の写真 → R2 の物 → 中身のファイル、の順に確かめる。問題の一覧を返す */
export function problemsIn({ integrity, objects, photos }: StateFacts): string[] {
  const problems = integrity.filter((i) => i.result !== "ok").map((i) => `${i.db}: ${i.result}`);
  const keys = new Set<string>();
  for (const o of objects) {
    keys.add(o.key);
    if (o.blobId && !o.blobExists) problems.push(`R2 の中身が無い: ${o.key}`);
  }
  for (const p of photos) {
    if (!keys.has(p.r2Key)) problems.push(`写真の行に対応する R2 の物が無い: ${p.r2Key}`);
    if (p.smallKey && !keys.has(p.smallKey)) problems.push(`写真の行に対応する小さな版の R2 の物が無い: ${p.smallKey}`);
  }
  return problems;
}

/**
 * 写す順。D1 → R2 の台帳 → R2 の中身。写真は R2 に置いてから D1 に行を書くので、
 * 先に D1 を取ると、取った行の物は必ずあとから取る R2 に入っている。動いている最中でも壊れた状態は写さない
 */
function copyState(io: DataIO, src: string, dest: string) {
  io.makeDir(dest);
  for (const name of ["d1", "r2"]) {
    const files = io.files(path.join(src, name));
    const copy = (file: string, how: (from: string, to: string) => void) => {
      const to = path.join(dest, path.relative(src, file));
      io.makeDir(path.dirname(to));
      how(file, to);
    };
    // sqlite は .backup で写す。-wal / -shm は、その中に入るので写さない
    for (const file of files) if (/\.sqlite$/.test(file)) copy(file, (from, to) => io.backupSqlite(from, to));
    for (const file of files) if (!/\.sqlite(-wal|-shm)?$/.test(file)) copy(file, (from, to) => io.copyFile(from, to));
  }
}

export const stamp = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

const verify = (io: DataIO, v3: string) => problemsIn(io.inspect(v3));

/** 取れたら置き場所を返す。取れる状態でなければ null（まだ何も無い） */
function backup(io: DataIO, suffix = ""): string | null {
  const v3 = path.join(io.paths.state, V3);
  if (!io.exists(path.join(v3, "d1"))) return null;
  // 同じ秒に 2 回取っても、前のバックアップを上書きしない
  const name = stamp(io.now()) + suffix;
  let dest = path.join(io.paths.backups, name);
  for (let n = 2; io.exists(dest); n++) dest = path.join(io.paths.backups, `${name}-${n}`);
  for (let attempt = 1; attempt <= 3; attempt++) {
    remove(io, dest); // 前の試行で残った分だけ
    copyState(io, v3, dest);
    const problems = verify(io, dest);
    if (problems.length === 0) return dest;
    io.warn(`バックアップの確認で問題がありました（${attempt}/3）: ${problems.slice(0, 3).join(" / ")}`);
  }
  remove(io, dest);
  return refuse("バックアップを確実に取れませんでした。開発サーバーを止めてからもう一度実行してください");
}

/** 適用した記録から、どれかの D1 に足りないマイグレーションがあるか */
export function migrationState(names: string[], applied: string[][]): { pending: boolean; hasData: boolean } {
  return {
    pending: applied.length === 0 || applied.some((done) => names.some((name) => !done.includes(name))),
    hasData: applied.some((done) => done.length > 0),
  };
}

const stateOf = (io: DataIO, v3: string) => migrationState(io.migrationNames(), io.appliedMigrations(v3));

async function requireStopped(io: DataIO, what: string) {
  if (await io.serverIsUp()) refuse(`${what}は、開発サーバー（ポート ${io.paths.port}）を止めてから実行してください`);
}

async function prepare(io: DataIO) {
  const { state, legacy } = io.paths;
  io.makeDir(state);
  const legacyV3 = path.join(legacy, V3);
  if (!io.exists(path.join(legacyV3, "d1"))) return;
  if (io.exists(path.join(state, V3, "d1"))) {
    io.warn(`古い状態が ${legacy} に残っています。いまは ${state} を使っています（古い方は使われません）`);
    return;
  }
  await requireStopped(io, "データの移動");
  copyState(io, legacyV3, path.join(state, V3));
  const problems = verify(io, path.join(state, V3));
  if (problems.length > 0) {
    remove(io, path.join(state, V3));
    refuse(`古い状態を移せませんでした（元は消していません）: ${problems.slice(0, 3).join(" / ")}`);
  }
  io.rename(legacy, `${legacy}.moved-to-app-support`);
  io.log(`以前の状態を ${state} へ移しました（元は ${legacy}.moved-to-app-support に残してあります）`);
}

async function restore(io: DataIO, arg: string | undefined) {
  const { state, backups, data } = io.paths;
  if (!arg) refuse("使い方: mise run restore <バックアップのフォルダ>");
  await requireStopped(io, "復元");
  const folder = path.isAbsolute(arg!) ? arg! : io.exists(arg!) ? path.resolve(arg!) : path.join(backups, arg!);
  if (!io.exists(path.join(folder, "d1")) || !io.isDirectory(folder)) refuse(`バックアップではありません（d1/ が無い）: ${folder}`);
  const bad = verify(io, folder);
  if (bad.length > 0) refuse(`このバックアップは壊れています: ${bad.slice(0, 3).join(" / ")}`);
  const safety = backup(io, "-before-restore");
  if (safety) io.log(`いまの状態を先に退避しました: ${safety}`);
  const staging = path.join(data, "state.restoring");
  remove(io, staging);
  copyState(io, folder, path.join(staging, V3));
  // 古いバックアップには、いまのコードが使う列が無いことがある。置き換える前に適用するので、失敗してもいまの状態は残る
  try {
    if (stateOf(io, path.join(staging, V3)).pending) io.applyMigrations(staging);
  } catch {
    remove(io, staging);
    refuse("復元したデータにマイグレーションを適用できませんでした（いまの状態はそのままです）");
  }
  const after = verify(io, path.join(staging, V3));
  if (after.length > 0) {
    remove(io, staging);
    refuse(`復元の確認に失敗しました（いまの状態はそのままです）: ${after.slice(0, 3).join(" / ")}`);
  }
  remove(io, state);
  io.rename(staging, state);
  io.log(`復元しました: ${folder} → ${state}`);
}

export async function runData(io: DataIO, command: string | undefined, arg?: string): Promise<void> {
  const { state } = io.paths;
  if (command === "prepare") {
    await prepare(io);
  } else if (command === "backup") {
    const dest = backup(io);
    if (!dest) refuse(`バックアップするデータがありません（${path.join(state, V3, "d1")} が無い）`);
    io.log(`バックアップしました: ${dest}`);
  } else if (command === "migrate") {
    const { pending, hasData } = stateOf(io, path.join(state, V3));
    if (pending) {
      const dest = hasData ? backup(io, "-before-migrate") : null;
      if (dest) io.log(`マイグレーションの前にバックアップしました: ${dest}`);
      io.applyMigrations(state);
    }
  } else if (command === "restore") {
    await restore(io, arg);
  } else if (command === "reset") {
    await requireStopped(io, "リセット");
    const dest = backup(io, "-before-reset");
    io.log(dest ? `消す前にバックアップしました: ${dest}` : "バックアップするデータはありませんでした");
    remove(io, state);
    io.makeDir(state);
    io.log(`${state} を空にしました（backups/ はそのままです）`);
  } else {
    refuse("使い方: node scripts/data.ts prepare | backup | migrate | restore <フォルダ> | reset");
  }
}
