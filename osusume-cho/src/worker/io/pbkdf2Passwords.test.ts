import { afterEach, expect, it, vi } from "vitest";
import type { GivenPassword, NewPassword } from "../domain/password";
import { pbkdf2Passwords } from "./pbkdf2Passwords";

const given = (raw: string) => raw as GivenPassword;
afterEach(() => vi.restoreAllMocks());

it("accepts only the same password, and salts each hash", async () => {
  const [a, b] = [await pbkdf2Passwords.hash("password1" as NewPassword), await pbkdf2Passwords.hash("password1" as NewPassword)];
  expect(a).not.toBe(b);
  expect(await pbkdf2Passwords.verify(given("password1"), a)).toBe(true);
  expect(await pbkdf2Passwords.verify(given("password2"), a)).toBe(false);
});

it("still opens a hash made with these settings", async () => {
  // Node の pbkdf2Sync("password1", "0123456789abcdef", 100000, 32, "sha256") で作った値
  const stored = "pbkdf2-sha256$100000$MDEyMzQ1Njc4OWFiY2RlZg==$sRkA8F7BgSq4rm3vUTR7V5XaUvpaM849RGkGSVVtxQo=" as Awaited<ReturnType<typeof pbkdf2Passwords.hash>>;
  expect(await pbkdf2Passwords.verify(given("password1"), stored)).toBe(true);
});

it("computes as much for someone who does not exist", async () => {
  // 時間そのものは揺れるので、WebCrypto に頼んだ計算の量を比べる
  const derive = vi.spyOn(crypto.subtle, "deriveBits");
  const stored = await pbkdf2Passwords.hash("password1" as NewPassword);
  const workFor = async (hash: typeof stored | null) => {
    derive.mockClear();
    expect(await pbkdf2Passwords.verify(given("wrong-one"), hash)).toBe(false);
    return derive.mock.calls.map(([algorithm, , bits]) => {
      const { name, hash: digest, iterations, salt } = algorithm as SubtleCryptoDeriveKeyAlgorithm;
      return { name, digest, iterations, saltBytes: (salt as Uint8Array).byteLength, bits };
    });
  };
  const expected = [{ name: "PBKDF2", digest: "SHA-256", iterations: 100_000, saltBytes: 16, bits: 256 }];
  expect(await workFor(stored)).toEqual(expected);
  expect(await workFor(null)).toEqual(expected);
});
