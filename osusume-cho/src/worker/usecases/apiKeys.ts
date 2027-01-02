import { type ApiKey, ApiKeyId, KEY_PREFIX, KEY_RATE, type KeyHolder, type KeyName, MAX_KEYS_PER_USER } from "../domain/apiKey";
import type { NotFound } from "../domain/errors";
import type { UserId } from "../domain/ids";
import { err, ok, type Result } from "../domain/result";
import { shift } from "../domain/time";
import type { ApiKeysPort } from "../ports/apiKeys";
import type { NewId, NewToken, Now } from "../ports/system";

/** キーそのもの（token）を返すのは、ここの1回だけ。保存するのはハッシュ */
export const issueKey =
  ({ keys, newId, newToken, hash, now }: { keys: Pick<ApiKeysPort, "add">; newId: NewId; newToken: NewToken; hash: (value: string) => Promise<string>; now: Now }) =>
  async (owner: UserId, name: KeyName): Promise<Result<ApiKey & { readonly token: string }, { readonly kind: "too_many_keys" }>> => {
    const token = `${KEY_PREFIX}${newToken()}`;
    const key: ApiKey = { id: ApiKeyId(newId()), name, canEdit: false, createdAt: now(), lastUsedAt: null };
    const added = await keys.add(owner, { id: key.id, name, hash: await hash(token), createdAt: key.createdAt }, MAX_KEYS_PER_USER);
    return added === "full" ? err({ kind: "too_many_keys" }) : ok({ ...key, token });
  };

export const changeKey =
  ({ keys }: { keys: Pick<ApiKeysPort, "setCanEdit"> }) =>
  async (owner: UserId, id: ApiKeyId, canEdit: boolean): Promise<Result<null, NotFound<"key">>> =>
    (await keys.setCanEdit(owner, id, canEdit)) === "saved" ? ok(null) : err({ kind: "not_found", what: "key" });

export const stopKey =
  ({ keys }: { keys: Pick<ApiKeysPort, "remove"> }) =>
  async (owner: UserId, id: ApiKeyId): Promise<Result<null, NotFound<"key">>> =>
    (await keys.remove(owner, id)) === "removed" ? ok(null) : err({ kind: "not_found", what: "key" });

export type KeyRefusal = { readonly kind: "key_required" | "rate_limited" };

/** Authorization の値から、呼んでいる人を決める。キーが無い・止めた・違う、はどれも同じ key_required */
export const authenticate =
  ({ keys, hash, now }: { keys: Pick<ApiKeysPort, "use">; hash: (value: string) => Promise<string>; now: Now }) =>
  async (authorization: string | undefined): Promise<Result<KeyHolder, KeyRefusal>> => {
    const token = /^Bearer ([A-Za-z0-9_-]{1,200})$/.exec(authorization ?? "")?.[1];
    if (!token?.startsWith(KEY_PREFIX)) return err({ kind: "key_required" });
    const at = now();
    const used = await keys.use(await hash(token), at, shift(at, -KEY_RATE.windowMs));
    if (!used) return err({ kind: "key_required" });
    const { count, ...holder } = used;
    return count > KEY_RATE.max ? err({ kind: "rate_limited" }) : ok(holder);
  };
