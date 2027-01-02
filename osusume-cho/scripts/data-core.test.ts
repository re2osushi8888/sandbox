import path from "node:path";
import { describe, expect, it } from "vitest";
import { type DataIO, mayRemove, migrationState, problemsIn, runData, type StateFacts } from "./data-core.ts";

const OK: StateFacts = { integrity: [], objects: [], photos: [] };
const NOW = new Date(2026, 0, 2, 3, 4, 5);
const STAMP = "20260102-030405";

/** 置き場を、ファイルの名前と中身の表にした偽物。calls には、外に効くことだけを順に残す */
function fake(files: Record<string, string>, over: Partial<DataIO> = {}) {
  const store = new Map(Object.entries(files));
  const calls: string[] = [];
  const logs: string[] = [];
  const warns: string[] = [];
  const under = (dir: string) => [...store.keys()].filter((f) => f === dir || f.startsWith(`${dir}/`));
  const copy = (from: string, to: string) => void store.set(to, store.get(from)!);
  const io: DataIO = {
    paths: { state: "/data/state", backups: "/data/backups", data: "/data", legacy: "/repo/.wrangler/state", port: 5173 },
    safeBase: () => "/data",
    exists: (target) => under(target).length > 0,
    isDirectory: (target) => !store.has(target),
    isSymlink: () => false,
    makeDir: () => {},
    removeTree: (target) => {
      for (const f of under(target)) store.delete(f);
    },
    rename: (from, to) => {
      for (const f of under(from)) {
        store.set(to + f.slice(from.length), store.get(f)!);
        store.delete(f);
      }
    },
    files: under,
    backupSqlite: (from, to) => (calls.push(`sqlite ${from}`), copy(from, to)),
    copyFile: (from, to) => (calls.push(`copy ${from}`), copy(from, to)),
    inspect: () => OK,
    migrationNames: () => ["0001.sql", "0002.sql"],
    // ファイルの中身を、適用済みのマイグレーションの数として読む
    appliedMigrations: (v3) => under(path.join(v3, "d1")).map((f) => ["0001.sql", "0002.sql"].slice(0, Number(store.get(f)))),
    applyMigrations: (persistTo) => {
      calls.push(`apply ${persistTo}`);
      for (const f of under(path.join(persistTo, "v3", "d1"))) store.set(f, "2");
    },
    serverIsUp: async () => false,
    now: () => NOW,
    log: (m) => logs.push(m),
    warn: (m) => warns.push(m),
    ...over,
  };
  const names = () => [...store.keys()].sort();
  return { io, store, calls, logs, warns, names };
}

const DB = "/data/state/v3/d1/x/a.sqlite";
const OLD = "/data/backups/old/d1/x/a.sqlite";

describe("migrate", () => {
  it("適用するものがあるときだけ、バックアップを取ってから適用する", async () => {
    const f = fake({ [DB]: "1" });
    await runData(f.io, "migrate");
    expect(f.calls).toEqual([`sqlite ${DB}`, "apply /data/state"]);
    expect(f.store.get(`/data/backups/${STAMP}-before-migrate/d1/x/a.sqlite`)).toBe("1");
    await runData(f.io, "migrate");
    expect(f.calls).toHaveLength(2);
  });

  it("まだデータが無ければ、バックアップせずに適用する", async () => {
    const f = fake({});
    await runData(f.io, "migrate");
    expect(f.calls).toEqual(["apply /data/state"]);
  });

  it("どれか1つの D1 に足りなければ、適用が要る", () => {
    expect(migrationState(["a", "b"], [["a", "b"]])).toEqual({ pending: false, hasData: true });
    expect(migrationState(["a", "b"], [["a", "b"], ["a"]])).toEqual({ pending: true, hasData: true });
    expect(migrationState(["a"], [])).toEqual({ pending: true, hasData: false });
  });
});

describe("backup", () => {
  it("D1、R2 の台帳、R2 の中身の順に写し、-wal と -shm は写さない", async () => {
    const f = fake({ "/data/state/v3/r2/b/blobs/1": "", "/data/state/v3/r2/m/r.sqlite": "", "/data/state/v3/r2/m/r.sqlite-wal": "", [DB]: "2", [`${DB}-shm`]: "" });
    await runData(f.io, "backup");
    expect(f.calls).toEqual([`sqlite ${DB}`, "sqlite /data/state/v3/r2/m/r.sqlite", "copy /data/state/v3/r2/b/blobs/1"]);
    expect(f.logs).toEqual([`バックアップしました: /data/backups/${STAMP}`]);
  });

  it("同じ秒に取っても、前のものを上書きしない", async () => {
    const f = fake({ [DB]: "2", [`/data/backups/${STAMP}/d1/x/a.sqlite`]: "前" });
    await runData(f.io, "backup");
    expect(f.store.get(`/data/backups/${STAMP}/d1/x/a.sqlite`)).toBe("前");
    expect(f.store.get(`/data/backups/${STAMP}-2/d1/x/a.sqlite`)).toBe("2");
  });

  it("確認に3回失敗したら、残さずに断る", async () => {
    const f = fake({ [DB]: "2" }, { inspect: () => ({ ...OK, photos: [{ r2Key: "p", smallKey: null }] }) });
    await expect(runData(f.io, "backup")).rejects.toThrow(/確実に取れません/);
    expect(f.warns).toHaveLength(3);
    expect(f.names()).toEqual([DB]);
  });

  it("データが無ければ断る", async () => {
    await expect(runData(fake({}).io, "backup")).rejects.toThrow(/データがありません/);
  });
});

describe("restore", () => {
  it("古いバックアップには、置き換える前にマイグレーションを適用し、いまの状態は退避する", async () => {
    const f = fake({ [DB]: "2", [OLD]: "1" });
    await runData(f.io, "restore", "old");
    expect(f.calls.filter((c) => c.startsWith("apply"))).toEqual(["apply /data/state.restoring"]);
    expect(f.names()).toEqual([`/data/backups/${STAMP}-before-restore/d1/x/a.sqlite`, OLD, DB]);
    expect(f.store.get(DB)).toBe("2");
    expect(f.store.get(OLD)).toBe("1");
  });

  const untouched = async (over: Partial<DataIO>, message: RegExp) => {
    const f = fake({ [DB]: "今", [OLD]: "1" }, over);
    await expect(runData(f.io, "restore", "old")).rejects.toThrow(message);
    expect(f.store.get(DB)).toBe("今");
    expect(f.names().filter((n) => n.startsWith("/data/state.restoring"))).toEqual([]);
  };
  const broken: StateFacts = { ...OK, integrity: [{ db: "a", result: "壊れ" }] };

  it("壊れたバックアップ、適用の失敗、戻したあとの確認の失敗では、いまの状態をそのままにする", async () => {
    await untouched({ inspect: () => broken }, /壊れています/);
    await untouched(
      {
        applyMigrations: () => {
          throw new Error("wrangler");
        },
        appliedMigrations: () => [[]],
      },
      /適用できませんでした/,
    );
    await untouched({ inspect: (v3) => (v3.includes("restoring") ? broken : OK) }, /復元の確認に失敗/);
  });

  it("フォルダの指定が無い、バックアップでない、開発サーバーが動いているときは断る", async () => {
    await expect(runData(fake({}).io, "restore")).rejects.toThrow(/使い方/);
    await expect(runData(fake({}).io, "restore", "none")).rejects.toThrow(/バックアップではありません/);
    const up = fake({ [DB]: "2", [OLD]: "2" }, { serverIsUp: async () => true });
    await expect(runData(up.io, "restore", "old")).rejects.toThrow(/止めてから/);
    await expect(runData(up.io, "reset")).rejects.toThrow(/止めてから/);
    expect(up.calls).toEqual([]);
  });
});

describe("reset と prepare", () => {
  it("reset は、バックアップを取ってから state だけを消す", async () => {
    const f = fake({ [DB]: "2", [OLD]: "1" });
    await runData(f.io, "reset");
    expect(f.names()).toEqual([`/data/backups/${STAMP}-before-reset/d1/x/a.sqlite`, OLD]);
  });

  const LEGACY = "/repo/.wrangler/state/v3/d1/x/a.sqlite";

  it("prepare は、古い状態を移して、元は名前を変えて残す。確認に失敗したら移さない", async () => {
    const f = fake({ [LEGACY]: "2" });
    await runData(f.io, "prepare");
    expect(f.names()).toEqual([DB, "/repo/.wrangler/state.moved-to-app-support/v3/d1/x/a.sqlite"]);
    const bad = fake({ [LEGACY]: "2" }, { inspect: () => ({ ...OK, photos: [{ r2Key: "p", smallKey: null }] }) });
    await expect(runData(bad.io, "prepare")).rejects.toThrow(/移せませんでした/);
    expect(bad.names()).toEqual([LEGACY]);
  });

  it("すでに新しい置き場にあれば、触らない", async () => {
    const f = fake({ [LEGACY]: "1", [DB]: "2" });
    await runData(f.io, "prepare");
    expect(f.store.get(DB)).toBe("2");
    expect(f.warns).toHaveLength(1);
  });
});

describe("確かめと、消せる場所", () => {
  it("壊れた sqlite と、中身の無い物や写真を挙げる", () => {
    expect(
      problemsIn({
        integrity: [{ db: "a", result: "ok" }, { db: "b", result: "bad" }],
        objects: [{ key: "k", blobId: "1", blobExists: false }, { key: "inline", blobId: null, blobExists: false }],
        photos: [{ r2Key: "inline", smallKey: "gone-small" }, { r2Key: "gone", smallKey: null }],
      }),
    ).toEqual(["b: bad", "R2 の中身が無い: k", "写真の行に対応する小さな版の R2 の物が無い: gone-small", "写真の行に対応する R2 の物が無い: gone"]);
  });

  it("置き場の中の state と backups の1つだけを消せる", () => {
    expect(["/data/state", "/data/state.restoring", "/data/backups/x"].map((t) => mayRemove("/data", t))).toEqual([true, true, true]);
    expect(["/data", "/data/backups", "/data/other", "/", "/data/state/../../etc"].map((t) => mayRemove("/data", t))).toEqual([false, false, false, false, false]);
  });

  it("リンクは消さない", async () => {
    const f = fake({ [DB]: "2" }, { isSymlink: () => true });
    await expect(runData(f.io, "reset")).rejects.toThrow(/リンクは消しません/);
    expect(f.store.has(DB)).toBe(true);
  });
});
