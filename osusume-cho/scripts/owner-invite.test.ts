import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { type InviteIO, ownerInvite } from "./owner-invite-core.ts";
import { ownerInviteSql } from "./owner-invite-sql.ts";

const migrations = path.resolve(import.meta.dirname, "../migrations");

function fake(made: boolean) {
  const executed: { sql: string; remote: boolean }[] = [];
  const logs: string[] = [];
  const io: InviteIO = {
    execute: (sql, remote) => (executed.push({ sql, remote }), `⛅️ wrangler\n${JSON.stringify([{ results: [] }, { results: made ? [{ id: "x" }] : [] }])}`),
    newId: () => "00000000-0000-0000-0000-000000000000",
    newToken: () => "the-token",
    now: () => new Date("2026-01-01T00:00:00.000Z"),
    log: (m) => logs.push(m),
  };
  return { io, executed, logs };
}

describe("ownerInvite", () => {
  it("URL の origin にトークンを付けて出し、D1 にはハッシュだけを渡す", async () => {
    const f = fake(true);
    await ownerInvite(f.io, ["https://osusume.example/anything"]);
    expect(f.logs[1]).toBe("  https://osusume.example/join/the-token");
    expect(f.executed).toHaveLength(1);
    expect(f.executed[0]!.remote).toBe(false);
    expect(f.executed[0]!.sql).toContain(createHash("sha256").update("the-token").digest("hex"));
    expect(f.executed[0]!.sql).not.toContain("the-token");
  });

  it("--remote は、公開先の D1 に書く", async () => {
    const f = fake(true);
    await ownerInvite(f.io, ["https://osusume.example", "--remote"]);
    expect(f.executed[0]!.remote).toBe(true);
  });

  it("URL が無いときと、公開先に http を渡したときは、何もせずに断る", async () => {
    const f = fake(true);
    await expect(ownerInvite(f.io, [])).rejects.toThrow(/URL/);
    await expect(ownerInvite(f.io, ["http://osusume.example", "--remote"])).rejects.toThrow(/https/);
    expect(f.executed).toEqual([]);
  });

  it("1本も入らなければ、リンクを出さずに断る", async () => {
    const f = fake(false);
    await expect(ownerInvite(f.io, ["https://osusume.example"])).rejects.toThrow(/もう登録済み/);
    expect(f.logs).toEqual([]);
  });
});

// SQL そのものは、本物の SQLite（メモリ上）にマイグレーションを流して確かめる
describe("ownerInviteSql", () => {
  const book = () => {
    const db = new DatabaseSync(":memory:");
    for (const file of readdirSync(migrations).sort()) db.exec(readFileSync(path.join(migrations, file), "utf8"));
    const run = () => {
      const [clear, insert] = ownerInviteSql({ id: randomUUID(), hash: randomUUID().replaceAll("-", "").repeat(2), now: new Date("2026-01-01T00:00:00.000Z") });
      db.exec(clear!);
      return db.prepare(insert!).all().length;
    };
    const count = () => db.prepare("SELECT user_id, expires_at FROM invitations").all();
    return { db, run, count };
  };

  it("1日で切れる招待を1本だけ持つ。作り直すと、前の使っていない1本は消える", () => {
    const { run, count } = book();
    expect([run(), run()]).toEqual([1, 1]);
    expect(count()).toEqual([{ user_id: null, expires_at: "2026-01-02T00:00:00.000Z" }]);
  });

  it.each([
    ["Google", "UPDATE users SET google_sub = 'g' WHERE id = 'owner'"],
    ["パスワード", "INSERT INTO passwords (user_id, login_id, hash) VALUES ('owner', 'me', 'h')"],
  ])("持ち主が%sで登録済みなら、何も入れない", (_, register) => {
    const { db, run, count } = book();
    db.exec("INSERT OR IGNORE INTO users (id, created_at) VALUES ('owner', '2026-01-01T00:00:00.000Z')");
    db.exec(register);
    expect(run()).toBe(0);
    expect(count()).toEqual([]);
  });
});
