// owner-invite.ts の判断と手順。wrangler は起こさず、渡された口を使う
import { ownerInviteSql, sha256 } from "./owner-invite-sql.ts";

/** 理由を画面に出して、失敗で終わる */
export class Refusal extends Error {}
const refuse = (message: string): never => {
  throw new Refusal(message);
};

export interface InviteIO {
  /** D1 で SQL を流し、wrangler の --json の出力を返す */
  execute(sql: string, remote: boolean): string;
  newId(): string;
  newToken(): string;
  now(): Date;
  log(message: string): void;
}

export async function ownerInvite(io: InviteIO, [url = "", ...flags]: string[]): Promise<void> {
  const remote = flags.includes("--remote");
  const origin = URL.canParse(url) ? new URL(url).origin : refuse("公開した URL を渡してください（例: https://osusume-cho.example.workers.dev）");
  if (remote && !origin.startsWith("https://")) refuse("公開した URL は https で始まるものにしてください");

  const token = io.newToken();
  // トークンは渡さない。コマンドの引数や D1 の記録に残るのは、ハッシュだけ
  const out = io.execute(ownerInviteSql({ id: io.newId(), hash: await sha256(token), now: io.now() }).join(";\n"), remote);
  const made = (JSON.parse(out.slice(out.indexOf("["))) as { results: unknown[] }[]).at(-1)?.results.length === 1;
  if (!made) refuse("持ち主はもう登録済みです。リンクは作りませんでした");

  io.log("持ち主のリンク（1回だけ、1日以内。ほかの人に送らない）:");
  io.log(`  ${origin}/join/${token}`);
}
