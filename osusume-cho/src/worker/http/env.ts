import type { KeyHolder } from "../domain/apiKey";
import type { UserId } from "../domain/ids";

export interface AppEnv {
  Bindings: Cloudflare.Env;
  Variables: {
    /** ログインしている人（requireUser が入れる）。友達リンクでは、リンクを作った人 */
    userId: UserId;
  };
}

/** /mcp。呼んでいる人はキーで決まる（Cookie は見ない） */
export interface McpEnv {
  Bindings: Cloudflare.Env;
  Variables: { key: KeyHolder };
}
