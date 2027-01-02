// 公開した帳面の、持ち主の最初の1本。ふつうの招待はアプリの画面から作る

const DAY = 86_400_000;

export const sha256 = async (text: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * 'owner' の帳面を開く招待（user_id が NULL）を1本入れる。期限は1日。まだ使っていない前の1本は消す。
 * 持ち主がもう登録していれば、何も入れない（RETURNING が空になる）
 */
export function ownerInviteSql({ id, hash, now }: { id: string; hash: string; now: Date }): string[] {
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f]{64}$/.test(hash)) throw new Error("id か hash の形が違います");
  const [created, expires] = [now, new Date(now.getTime() + DAY)].map((at) => at.toISOString());
  return [
    "DELETE FROM invitations WHERE user_id IS NULL AND id NOT IN (SELECT invitation_id FROM invitation_uses)",
    `INSERT INTO invitations (id, name, token_hash, created_at, expires_at) SELECT '${id}', '', '${hash}', '${created}', '${expires}' WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = 'owner' AND (u.google_sub IS NOT NULL OR EXISTS (SELECT 1 FROM passwords WHERE user_id = u.id))) RETURNING id`,
  ];
}
