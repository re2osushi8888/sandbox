import { type DisplayName, importedName } from "./login";
import { Timestamp } from "./time";

// Google ログイン（OpenID Connect）。受け取るのは名前・メール・アイコンだけ

export interface GoogleProfile {
  /** Google アカウントの変わらない番号 */
  readonly sub: string;
  readonly name: DisplayName;
  readonly email: string | null;
  readonly picture: string | null;
}

const ISSUERS: readonly unknown[] = ["https://accounts.google.com", "accounts.google.com"];

/** ID トークンの中身を確かめて読む。このアプリが、このログインのために頼んだものでなければ null */
export function profileFrom(claims: Record<string, unknown>, { clientId, nonce, now }: { clientId: string; nonce: string; now: Timestamp }): GoogleProfile | null {
  const { iss, aud, exp, sub, name, email, picture } = claims;
  if (!ISSUERS.includes(iss) || aud !== clientId || claims.nonce !== nonce) return null;
  if (typeof exp !== "number" || exp * 1000 <= Date.parse(now) || typeof sub !== "string" || !sub) return null;
  return {
    sub,
    name: importedName(name),
    email: typeof email === "string" ? email : null,
    picture: typeof picture === "string" && picture.startsWith("https://") ? picture : null,
  };
}

if (import.meta.vitest) {
  const { expect, it } = import.meta.vitest;
  const expected = { clientId: "me", nonce: "n", now: Timestamp(new Date(100_000)) };
  const claims = { iss: "https://accounts.google.com", aud: "me", nonce: "n", exp: 101, sub: "g-1", name: " はな ", email: "h@example.com", picture: "https://example.com/p.png" };

  it("reads the profile, and drops what it cannot use", () => {
    expect(profileFrom(claims, expected)).toEqual({ sub: "g-1", name: "はな", email: "h@example.com", picture: "https://example.com/p.png" });
    expect(profileFrom({ ...claims, name: 1, email: null, picture: "http://example.com/p.png" }, expected)).toEqual({ sub: "g-1", name: "", email: null, picture: null });
  });

  it.each([{ iss: "https://evil.example" }, { aud: "someone-else" }, { nonce: "other" }, { exp: 100 }, { exp: "101" }, { sub: "" }])("refuses %o", (wrong) => {
    expect(profileFrom({ ...claims, ...wrong }, expected)).toBeNull();
  });
}
