// リストのリンクに付ける招待は、URL の # の後ろに入れる。サーバーへの要求、参照元、プレビューの取得には乗らない

const HASH = /^#invite=([A-Za-z0-9_-]{16,100})$/;

export const withInvite = (url: string, token: string) => `${url}#invite=${token}`;
export const inviteIn = (hash: string): string | null => HASH.exec(hash)?.[1] ?? null;

/** 招待のメモにするリスト名。サーバーと同じく、文字の数で切る */
export const inviteLabel = (listName: string) => Array.from(listName).slice(0, 40).join("");
