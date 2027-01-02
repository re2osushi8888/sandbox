import { type Brand, type SessionToken, UserId } from "./ids";
import { ok } from "./result";
import { DAY, shift, Timestamp } from "./time";
import { type Parser, text } from "./values";

// どのログイン方法でも使うもの。方法ごとの型は password.ts と google.ts

/** どこで動いているか */
export type Stage = "local" | "production";

/** Mac のローカルで使う帳面の持ち主。ログインを付ける前からのデータは、この人のもの */
export const LOCAL_BOOK = UserId("owner");

/** 招待なしで登録できるか。公開したあとは、どのログイン方法でも招待が要る（usecases/invitations.ts の admit） */
export const signupOpen = (stage: Stage): boolean => stage === "local";

// ---- 人 ----

const NAME_MAX = 20;
export type DisplayName = Brand<string, "DisplayName">;
/** 改行などの見えない文字を除く（友達の画面の見出しに出るため） */
const clean = (name: string) => name.replace(/[\p{Cc}\p{Cf}]/gu, "").trim();

const typedName = text("名前", NAME_MAX);
export const displayName: Parser<DisplayName> = (value) => {
  const typed = typedName(value);
  return typed.ok ? ok(clean(typed.value) as DisplayName) : typed;
};
/** ほかのサービスでの名前。長ければ断らずに切る */
export const importedName = (value: unknown): DisplayName => (typeof value === "string" ? [...clean(value)].slice(0, NAME_MAX).join("") : "") as DisplayName;

export interface Account {
  readonly id: UserId;
  /** 友達の画面に出る名前。空なら出さない */
  readonly name: DisplayName;
  /** ID とパスワードをまだ決めていなければ null */
  readonly loginId: string | null;
  readonly email: string | null;
  readonly picture: string | null;
  /** Google アカウントをつないであるか */
  readonly linked: boolean;
}

// ---- セッション ----

export interface Session {
  readonly token: SessionToken;
  readonly userId: UserId;
  readonly expiresAt: Timestamp;
}

export const SESSION_LIFE = 90 * DAY;
// 残りがこれより短くなったら延ばす。使い続けている人は、ログインし直さずにすむ
const RENEW_BELOW = 60 * DAY;

export const sessionEnd = (now: Timestamp): Timestamp => shift(now, SESSION_LIFE);
export const needsRenewal = ({ expiresAt }: Pick<Session, "expiresAt">, now: Timestamp): boolean => expiresAt < shift(now, RENEW_BELOW);

if (import.meta.vitest) {
  const { expect, it } = import.meta.vitest;
  const at = (iso: string) => Timestamp(new Date(iso));

  it("opens sign-up without an invitation only on this Mac", () => {
    expect([signupOpen("local"), signupOpen("production")]).toEqual([true, false]);
  });

  it("removes invisible characters from a typed name, and refuses a long one", () => {
    expect(displayName(" 山田\n太郎​ ")).toEqual({ ok: true, value: "山田太郎" });
    expect(displayName("あ".repeat(21))).toEqual({ ok: false, error: { kind: "too_long", label: "名前", max: 20 } });
  });

  it("cuts an imported name instead of refusing it", () => {
    expect(importedName("あいうえおかきくけこさしすせそたちつてとな")).toBe("あいうえおかきくけこさしすせそたちつてと");
    expect(importedName(undefined)).toBe("");
  });

  it("keeps a session for 90 days, and renews it with less than 60 left", () => {
    expect(sessionEnd(at("2026-01-01T00:00:00Z"))).toBe("2026-04-01T00:00:00.000Z");
    expect(needsRenewal({ expiresAt: at("2026-03-02T00:00:00.000Z") }, at("2026-01-01T00:00:00Z"))).toBe(false);
    expect(needsRenewal({ expiresAt: at("2026-03-01T23:59:59.999Z") }, at("2026-01-01T00:00:00Z"))).toBe(true);
  });
}
