import type { Brand, InvitationId, InvitationToken, UserId } from "./ids";
import { type DisplayName, LOCAL_BOOK } from "./login";
import { DAY, shift, Timestamp } from "./time";
import { type ParsedBy, text } from "./values";

// 招待。1本で1人だけ登録できる。友達リンクと違い、リンクを見せるのは作ったときの1回だけ

/** だれに送るかのメモ。空でもよい */
export const inviteName = text("メモ", 40);
export type InviteName = ParsedBy<typeof inviteName>;

export interface Invitation {
  readonly id: InvitationId;
  readonly name: InviteName;
  readonly createdAt: Timestamp;
  readonly expiresAt: Timestamp;
  /** まだ使われていなければ null */
  readonly usedAt: Timestamp | null;
}

/** いま登録に使える招待 */
export interface LiveInvitation {
  /** 開く帳面。持ち主の帳面を開けるのは、DB に直接入れた1本だけ */
  readonly opens: "owner_book" | "new_book";
  /** 招待した人の名前。分からなければ空 */
  readonly from: DisplayName;
}

const INVITATION_LIFE = 7 * DAY;
export const invitationEnd = (now: Timestamp): Timestamp => shift(now, INVITATION_LIFE);

/** 招待を作れるのは、この帳面の持ち主だけ。登録した人がさらに人を呼ぶことはできない */
export const mayInvite = (user: UserId): boolean => user === LOCAL_BOOK;

/**
 * 登録してよいという許可。usecases/invitations.ts の admit だけが作る。人を新しく作る口はこれを受け取るので、
 * ログインの方法を足しても、招待を確かめずには登録できない
 */
export type Admission = Brand<
  {
    /** 人を作るのと同時に使う招待。null なら要らない（ローカル） */
    readonly invitation: InvitationToken | null;
    /** 招待が開く帳面。null なら新しい帳面 */
    readonly book: UserId | null;
  },
  "Admission"
>;

if (import.meta.vitest) {
  const { expect, it } = import.meta.vitest;

  it("ends 7 days after it was made", () => {
    expect(invitationEnd(Timestamp(new Date("2026-01-01T00:00:00Z")))).toBe("2026-01-08T00:00:00.000Z");
  });

  it("lets only the owner of this book invite", () => {
    expect([mayInvite("owner" as UserId), mayInvite("someone" as UserId)]).toEqual([true, false]);
  });
}
