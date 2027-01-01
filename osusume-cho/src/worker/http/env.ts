import type { UserId } from "../domain/ids";

export interface AppEnv {
  Bindings: Cloudflare.Env;
  Variables: {
    /** ログインしている人（requireUser が入れる）。友達リンクでは、リンクを作った人 */
    userId: UserId;
  };
}
