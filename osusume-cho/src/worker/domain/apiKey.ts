import type { Brand, UserId } from "./ids";
import type { Timestamp } from "./time";
import { type ParsedBy, text } from "./values";

// AI をつなぐキー。キーは人ごとで、その人の帳面だけを扱う

export type ApiKeyId = Brand<string, "ApiKeyId">;
export const ApiKeyId = (raw: string) => raw as ApiKeyId;

export const keyName = text("キーの名前", 40, { min: 1 });
export type KeyName = ParsedBy<typeof keyName>;

/** キーだと分かる始まり。開発サーバーの鍵番（owner-gate.ts）も、この形を見て /mcp を通す */
export const KEY_PREFIX = "osu_";
export const MAX_KEYS_PER_USER = 10;
/** 1つのキーが呼べる回数。1分ごとの枠で数える */
export const KEY_RATE = { max: 60, windowMs: 60_000 } as const;

export interface ApiKey {
  readonly id: ApiKeyId;
  readonly name: KeyName;
  readonly canEdit: boolean;
  readonly createdAt: Timestamp;
  readonly lastUsedAt: Timestamp | null;
}

/** /mcp を呼んでいる人と、そのキー */
export interface KeyHolder {
  readonly userId: UserId;
  readonly keyId: ApiKeyId;
  readonly name: KeyName;
  readonly canEdit: boolean;
}
