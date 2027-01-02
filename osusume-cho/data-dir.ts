import { realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// ローカルの D1 / R2 の置き場。worktree の中に置くと worktree ごと消えるので、外に出す。
// 値は mise.toml の OSUSUME_DATA_DIR が唯一の定義（ここには既定値を持たない）

/** 消してはいけない場所（/、ホーム、その親）や、浅すぎる場所は使わない */
export function assertSafeDir(dir: string): string {
  const resolved = path.resolve(dir);
  const home = os.homedir();
  const depth = resolved.split(path.sep).filter(Boolean).length;
  if (!path.isAbsolute(dir) || depth < 3 || resolved === home || home.startsWith(resolved + path.sep) || resolved.includes("'")) {
    throw new Error(`データの置き場として使えないパスです: ${JSON.stringify(dir)}（絶対パスで、ホームの中の深い場所にしてください）`);
  }
  return resolved;
}

/** 実体のパス。まだ無い部分は、ある所まで辿ってから足し直す（/tmp は /private/tmp へのリンク） */
function realPath(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    const parent = path.dirname(p);
    return parent === p ? p : path.join(realPath(parent), path.basename(p));
  }
}

// macOS のファイル名は大文字小文字を区別しないので、そろえて比べる
const within = (child: string, parent: string) => {
  const rel = path.relative(realPath(path.resolve(parent)).toLowerCase(), realPath(path.resolve(child)).toLowerCase());
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

const TEMP_DIRS = [os.tmpdir(), "/tmp", "/var/folders"];
/** 本物のデータの置き場。mise.toml の既定値と同じ（開くためではなく、断るために持つ） */
export const realDataDir = () => path.join(os.homedir(), "Library", "Application Support", "osusume-cho");

/** 一時の場所に置いた写しから、本物のデータを開こうとしているか */
export const isScratchOnRealData = (projectRoot: string, dir: string, realDir = realDataDir(), tempDirs: readonly string[] = TEMP_DIRS) =>
  tempDirs.some((temp) => within(projectRoot, temp)) && within(dir, realDir);

export function dataDir(): string {
  const raw = process.env.OSUSUME_DATA_DIR?.trim();
  if (!raw) throw new Error("OSUSUME_DATA_DIR が未設定です。`mise run <タスク>` から実行してください（mise.toml で定義しています）");
  const dir = assertSafeDir(raw);
  // Vite のプラグイン・データのスクリプト・mise のタスクは、どれも開く前にここを通る
  if (isScratchOnRealData(import.meta.dirname, dir)) {
    throw new Error(
      `止めました。このプロジェクトは一時の場所（${import.meta.dirname}）にあるのに、データの置き場が本物（${dir}）です。` +
        "何も開いていません。OSUSUME_DATA_DIR に別の場所を指定してから実行してください（例: OSUSUME_DATA_DIR=/private/tmp/osusume-scratch mise run dev）",
    );
  }
  return dir;
}

/** D1 / R2 の本体。Vite のプラグインも wrangler の --persist-to も、ここを使う（中身は v3/ の下に作られる） */
export const stateDir = () => path.join(dataDir(), "state");
export const backupsDir = () => path.join(dataDir(), "backups");
