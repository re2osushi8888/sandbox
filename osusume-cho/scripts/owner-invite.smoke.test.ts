import { createHash } from "node:crypto";
import { expect, inject, it } from "vitest";
import { copyBook } from "./testing/book.ts";

// 断る場合と SQL の中身は owner-invite.test.ts。ここは本物の wrangler につながることだけ
it("本物の wrangler で1本作り、URL だけにトークンを出す", async () => {
  const book = copyBook(inject("templates").new);
  try {
    // 断るときは、理由を出して失敗で終わる
    await expect(book.script("owner-invite")).rejects.toThrow(/URL/);
    const token = /^ {2}https:\/\/osusume\.example\/join\/([\w-]{32})$/m.exec(await book.script("owner-invite", "https://osusume.example/anything"))![1]!;
    expect(book.select("SELECT user_id, token_hash FROM invitations")).toEqual([{ user_id: null, token_hash: createHash("sha256").update(token).digest("hex") }]);
  } finally {
    book.remove();
  }
}, 60_000);
