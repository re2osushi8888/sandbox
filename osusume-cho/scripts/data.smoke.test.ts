import { expect, inject, it } from "vitest";
import { copyBook } from "./testing/book.ts";

// 手順の分かれ道は data-core.test.ts。ここは本物の sqlite3 と wrangler で、ひと回りだけする
it("migrate と restore を本物の道具で回すと、行もリンクも保存もメモも戻り、古いバックアップには列が足される", async () => {
  const book = copyBook(inject("templates").old);
  const hasSmallColumn = () => book.select("SELECT name FROM pragma_table_info('photos')").some((c) => c.name === "small_r2_key");
  try {
    book.exec("INSERT INTO users (id, created_at) VALUES ('owner', '2026-01-01T00:00:00.000Z'); INSERT INTO lists (id, name, created_at, user_id) VALUES ('kept', '残る', '2026-01-01T00:00:00.000Z', 'owner')");
    await book.script("data", "migrate");
    expect(hasSmallColumn()).toBe(true);
    const [old] = book.backups();
    expect(old).toMatch(/-before-migrate$/);
    // 適用した記録を本物の sqlite から読めていれば、2回目は何もしない
    await book.script("data", "migrate");
    expect(book.backups()).toHaveLength(1);

    book.exec(`INSERT INTO list_links (list_id, token, created_at) VALUES ('kept', 'token-of-the-kept-list-0000', '2026-01-01T00:00:00.000Z');
      INSERT INTO saved_lists (user_id, list_id, token_hash, memo, saved_at) VALUES ('owner', 'theirs', '${"a".repeat(64)}', '全体', '2026-01-01T00:00:00.000Z');
      INSERT INTO saved_place_memos (user_id, list_id, place_id, place_name, memo) VALUES ('owner', 'theirs', 'p', '喫茶', '窓ぎわ')`);

    // 古いバックアップに戻す（いまの状態は先に退避される）
    await book.script("data", "restore", old!);
    expect(hasSmallColumn()).toBe(true);
    expect(book.select("SELECT id FROM lists")).toEqual([{ id: "kept" }]);
    expect(book.select("SELECT * FROM list_links")).toEqual([]);

    // 退避したものに戻すと、あとで足したものも戻る
    await book.script("data", "restore", book.backups().find((name) => name.includes("-before-restore"))!);
    expect(book.select("SELECT list_id, token FROM list_links")).toEqual([{ list_id: "kept", token: "token-of-the-kept-list-0000" }]);
    expect(book.select("SELECT list_id, memo FROM saved_lists")).toEqual([{ list_id: "theirs", memo: "全体" }]);
    expect(book.select("SELECT place_name, memo FROM saved_place_memos")).toEqual([{ place_name: "喫茶", memo: "窓ぎわ" }]);
    // 断るときは、理由を出して失敗で終わる
    await expect(book.script("data", "restore", "no-such-backup")).rejects.toThrow(/バックアップではありません/);
  } finally {
    book.remove();
  }
}, 60_000);
