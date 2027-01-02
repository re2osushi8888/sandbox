import type { ApiKey, ApiKeyId, KeyHolder, KeyName } from "../domain/apiKey";
import type { UserId } from "../domain/ids";
import type { Timestamp } from "../domain/time";

export interface ApiKeysPort {
  readonly list: (owner: UserId) => Promise<ApiKey[]>;
  /** 数えるのと足すのは1文。上限（max）なら full */
  readonly add: (owner: UserId, key: { readonly id: ApiKeyId; readonly name: KeyName; readonly hash: string; readonly createdAt: Timestamp }, max: number) => Promise<"added" | "full">;
  readonly setCanEdit: (owner: UserId, id: ApiKeyId, canEdit: boolean) => Promise<"saved" | "missing">;
  readonly remove: (owner: UserId, id: ApiKeyId) => Promise<"removed" | "missing">;
  /**
   * ハッシュで引いて、使った日時と回数を1文で書き換える。count はいまの枠での回数（今回を含む）。
   * windowStart より前に始まった枠は、新しく数え直す。無いキーは null
   */
  readonly use: (hash: string, now: Timestamp, windowStart: Timestamp) => Promise<(KeyHolder & { readonly count: number }) | null>;
}
