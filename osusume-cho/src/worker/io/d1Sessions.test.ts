import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { SessionToken, UserId } from "../domain/ids";
import { Timestamp } from "../domain/time";
import { resetStorage } from "../testing/helpers";
import { d1Sessions } from "./d1Sessions";

resetStorage();

it("stores the SHA-256 of a token, and the stored value does not open the session", async () => {
  const sessions = d1Sessions(env.DB);
  const now = Timestamp(new Date("2026-01-01T00:00:00Z"));
  await sessions.start({ token: SessionToken("abc"), userId: UserId("owner"), expiresAt: Timestamp(new Date("2026-02-01T00:00:00Z")) }, { replacing: null, now });

  const sha256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  const row = await env.DB.prepare("SELECT token_hash FROM sessions WHERE expires_at = '2026-02-01T00:00:00.000Z'").first();
  expect(row).toEqual({ token_hash: sha256 });
  expect(await sessions.find(SessionToken("abc"), now)).toMatchObject({ userId: "owner" });
  expect(await sessions.find(SessionToken(sha256), now)).toBeNull();
});
