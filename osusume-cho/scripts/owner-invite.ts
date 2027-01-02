// 公開した帳面に、持ち主が最初に登録するためのリンクを1本作る。D1 に直接書くので、Cloudflare にログインしている人だけが実行できる。
// 使い方は docs/design.md の「公開の手順」。--remote を付けなければ、この Mac のローカルの D1 に作る（試す用）
// 判断と手順は owner-invite-core.ts。ここは本物の wrangler につなぐだけ
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { stateDir } from "../data-dir.ts";
import { ownerInvite, Refusal } from "./owner-invite-core.ts";

const root = path.resolve(import.meta.dirname, "..");

try {
  await ownerInvite(
    {
      execute: (sql, remote) => {
        const target = remote ? ["--remote"] : ["--local", "--persist-to", stateDir()];
        return execFileSync(path.join(root, "node_modules/.bin/wrangler"), ["d1", "execute", "DB", ...target, "--json", "--command", sql], { cwd: root, encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] });
      },
      newId: randomUUID,
      newToken: () => randomBytes(24).toString("base64url"),
      now: () => new Date(),
      log: (message) => console.log(message),
    },
    process.argv.slice(2),
  );
} catch (error) {
  if (!(error instanceof Refusal)) throw error;
  console.error(error.message);
  process.exit(1);
}
