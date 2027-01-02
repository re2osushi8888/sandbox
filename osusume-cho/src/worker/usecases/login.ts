import { type InvitationToken, SessionToken, type UserId } from "../domain/ids";
import { LOCAL_BOOK, needsRenewal, type Session, sessionEnd, signupOpen, type Stage } from "../domain/login";
import { keysOf } from "../domain/photo";
import type { AccountsPort, SessionsPort } from "../ports/login";
import type { PhotoStoragePort } from "../ports/photos";
import type { NewToken, Now } from "../ports/system";

// どのログイン方法も、人を決めたあとは startSession で終わる

/** replacing は、そのブラウザがいま持っているセッション */
export const startSession =
  ({ sessions, newToken, now }: { sessions: Pick<SessionsPort, "start">; newToken: NewToken; now: Now }) =>
  async (userId: UserId, replacing: SessionToken | null): Promise<Session> => {
    const at = now();
    const session = { token: SessionToken(newToken()), userId, expiresAt: sessionEnd(at) };
    await sessions.start(session, { replacing, now: at });
    return session;
  };

/** 残りが短くなったセッションを延ばす。延ばしたら true */
export const renewSession =
  ({ sessions, now }: { sessions: Pick<SessionsPort, "extend">; now: Now }) =>
  async (session: Session): Promise<boolean> => {
    const at = now();
    return needsRenewal(session, at) && (await sessions.extend(session.token, sessionEnd(at))) === "extended";
  };

/**
 * ログインの方法がまだ1つも無い、ローカルの帳面。最初に登録した人のものにする。
 * 公開したあとは必ず null（知らない人に渡さない）。招待された人にも渡さない
 */
export const claimableBook =
  ({ accounts, stage }: { accounts: Pick<AccountsPort, "hasLogin">; stage: Stage }) =>
  async (invitation: InvitationToken | null): Promise<UserId | null> =>
    invitation === null && signupOpen(stage) && !(await accounts.hasLogin(LOCAL_BOOK)) ? LOCAL_BOOK : null;

/** 場所・写真・リスト・リンク・質問・ログインの記録を、全部消す */
export const removeAccount =
  ({ accounts, sessions, photoStorage }: { accounts: Pick<AccountsPort, "photosOf" | "remove">; sessions: Pick<SessionsPort, "end">; photoStorage: Pick<PhotoStoragePort, "remove"> }) =>
  async (id: UserId, token: SessionToken | null): Promise<void> => {
    const photos = await accounts.photosOf(id);
    if (token) await sessions.end(token);
    // 行を消したあとで中身を消す。途中で失敗しても、中身の無い写真を指す行は残らない
    await accounts.remove(id);
    await photoStorage.remove(photos.flatMap(keysOf));
  };
