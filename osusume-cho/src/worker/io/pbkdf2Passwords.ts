import type { PasswordHash } from "../domain/password";
import type { PasswordsPort } from "../ports/password";

/** Workers の WebCrypto が受け付ける上限。回数はハッシュと一緒に持つので、あとから変えられる */
const ITERATIONS = 100_000;

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (ch) => ch.charCodeAt(0));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

/** 「pbkdf2-sha256$回数$塩$ハッシュ」 */
const format = (salt: Uint8Array, hash: Uint8Array) => ["pbkdf2-sha256", ITERATIONS, toBase64(salt), toBase64(hash)].join("$") as PasswordHash;

// ID が無いときに代わりに確かめるもの。本物と同じ長さと回数
const NOBODY = format(new TextEncoder().encode("no such user...."), new TextEncoder().encode("x".repeat(32)));

export const pbkdf2Passwords: PasswordsPort = {
  hash: async (password) => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return format(salt, await derive(password, salt, ITERATIONS));
  },

  verify: async (password, stored) => {
    const [, iterations, salt, hash] = (stored ?? NOBODY).split("$");
    const [actual, expected] = [await derive(password, fromBase64(salt!), Number(iterations)), fromBase64(hash!)];
    // 途中で打ち切らず、全部比べる
    const same = actual.length === expected.length && actual.reduce((diff, byte, i) => diff | (byte ^ expected[i]!), 0) === 0;
    return same && stored !== null;
  },
};
