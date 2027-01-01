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

export function dataDir(): string {
  const raw = process.env.OSUSUME_DATA_DIR?.trim();
  if (!raw) throw new Error("OSUSUME_DATA_DIR が未設定です。`mise run <タスク>` から実行してください（mise.toml で定義しています）");
  return assertSafeDir(raw);
}

/** D1 / R2 の本体。Vite のプラグインも wrangler の --persist-to も、ここを使う（中身は v3/ の下に作られる） */
export const stateDir = () => path.join(dataDir(), "state");
export const backupsDir = () => path.join(dataDir(), "backups");
