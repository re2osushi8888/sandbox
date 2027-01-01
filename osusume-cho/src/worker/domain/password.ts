import type { InputError, LoginInputError } from "./errors";
import type { Brand, UserId } from "./ids";
import { err, ok } from "./result";
import { MINUTE } from "./time";
import type { Parser } from "./values";

// ID とパスワードのログイン

/** 大文字小文字と全角をそろえた、打ったままの ID。決まりに合わないこともある */
export type GivenLoginId = Brand<string, "GivenLoginId" | "LoginId">;
/** 決まりに合う ID */
export type LoginId = Brand<string, "LoginId">;
/** 決まり（長さ）を満たす、これから使うパスワード */
export type NewPassword = Brand<string, "NewPassword">;
/** 確かめるために打ったパスワード。決まりより短いこともある */
export type GivenPassword = Brand<string, "GivenPassword">;
export type PasswordHash = Brand<string, "PasswordHash">;

export interface Credential {
  readonly userId: UserId;
  readonly loginId: LoginId;
  readonly hash: PasswordHash;
}

/** 15分に10回まで。文言（http/failure.ts）にも「15分」とある */
export const ATTEMPT_LIMIT = 10;
export const ATTEMPT_WINDOW = 15 * MINUTE;

const normalized = (value: unknown) => (typeof value === "string" ? value.normalize("NFKC").trim().toLowerCase() : "");

export const loginId: Parser<LoginId, LoginInputError> = (value) => {
  const id = normalized(value);
  return /^[a-z0-9_.-]{3,30}$/.test(id) ? ok(id as LoginId) : err({ kind: "bad_login_id" });
};
/** ログインのときは、ID の決まりを理由に断らない（ID が無いときと同じ答えにする） */
export const givenLoginId: Parser<GivenLoginId, never> = (value) => ok(normalized(value).slice(0, 100) as GivenLoginId);

const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;
export const newPassword: Parser<NewPassword, LoginInputError> = (value) => {
  if (typeof value !== "string" || [...value].length < MIN_PASSWORD) return err({ kind: "password_too_short" });
  return value.length > MAX_PASSWORD ? err({ kind: "password_too_long" }) : ok(value as NewPassword);
};
/** 空白も含めて、打ったとおりに扱う */
export const givenPassword: Parser<GivenPassword, InputError> = (value) =>
  typeof value === "string" && value.length <= MAX_PASSWORD ? ok(value as GivenPassword) : err({ kind: "empty", label: "パスワード" });
/** 何も打っていない */
export const NO_PASSWORD = "" as GivenPassword;

if (import.meta.vitest) {
  const { expect, it } = import.meta.vitest;

  it("treats full-width and upper-case IDs as the same ID", () => {
    expect(loginId("　ＨＡＮＡ_０１ ")).toEqual({ ok: true, value: "hana_01" });
    expect(givenLoginId("　ＨＡＮＡ_０１ ")).toEqual({ ok: true, value: "hana_01" });
  });

  it("refuses IDs outside the rule only when choosing one", () => {
    for (const bad of ["ab", "a".repeat(31), "はな", "a b c", 1]) expect(loginId(bad)).toEqual({ ok: false, error: { kind: "bad_login_id" } });
    expect(givenLoginId("ab")).toEqual({ ok: true, value: "ab" });
  });

  it("asks for 8 to 200 characters, and keeps spaces", () => {
    expect(newPassword(" 234567 ")).toEqual({ ok: true, value: " 234567 " });
    expect(newPassword("🍜🍜🍜🍜🍜🍜🍜")).toEqual({ ok: false, error: { kind: "password_too_short" } });
    expect(newPassword("a".repeat(201))).toEqual({ ok: false, error: { kind: "password_too_long" } });
    expect(givenPassword("short")).toEqual({ ok: true, value: "short" });
  });
}
