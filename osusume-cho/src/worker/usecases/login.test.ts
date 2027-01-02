import { describe, expect, it } from "vitest";
import { InvitationToken, SessionToken, UserId } from "../domain/ids";
import type { Stage } from "../domain/login";
import type { PhotoKey } from "../domain/photo";
import { Timestamp } from "../domain/time";
import { claimableBook, removeAccount, renewSession } from "./login";

const ME = UserId("me");
const TOKEN = SessionToken("this-device");
const at = (iso: string) => Timestamp(new Date(iso));

describe("claimableBook", () => {
  const claim = (stage: Stage, hasLogin: boolean, invitation: InvitationToken | null = null) => claimableBook({ accounts: { hasLogin: async () => hasLogin }, stage })(invitation);

  it("offers the local book only while nobody can log in to it, and never once published", async () => {
    expect(await claim("local", false)).toBe("owner");
    expect(await claim("local", true)).toBeNull();
    expect(await claim("production", false)).toBeNull();
    expect(await claim("local", false, InvitationToken("invited"))).toBeNull();
  });
});

describe("renewSession", () => {
  const renew = async (expiresAt: string, stillThere = true) => {
    let saved: string = expiresAt;
    const sessions = {
      extend: async (_: SessionToken, until: Timestamp) => {
        if (stillThere) saved = until;
        return stillThere ? ("extended" as const) : ("missing" as const);
      },
    };
    const renewed = await renewSession({ sessions, now: () => at("2026-01-01T00:00:00Z") })({ token: TOKEN, userId: ME, expiresAt: at(expiresAt) });
    return [renewed, saved];
  };

  it("extends to 90 days only when it is running out, and does not bring back an ended one", async () => {
    expect(await renew("2026-03-20T00:00:00.000Z")).toEqual([false, "2026-03-20T00:00:00.000Z"]);
    expect(await renew("2026-01-10T00:00:00.000Z")).toEqual([true, "2026-04-01T00:00:00.000Z"]);
    expect(await renew("2026-01-10T00:00:00.000Z", false)).toEqual([false, "2026-01-10T00:00:00.000Z"]);
  });
});

describe("removeAccount", () => {
  /** 人の行を消すと、写真の行も一緒に消える。files は R2 に残っている中身 */
  const book = (rowsCanBeRemoved: boolean) => {
    const rows = new Map([[ME, [{ key: "a" as PhotoKey, smallKey: "a-s" as PhotoKey, contentType: "image/jpeg" }]]]);
    const files = new Set<string>(["a", "a-s", "someone-else"]);
    const sessions = new Set<SessionToken>([TOKEN]);
    const remove = removeAccount({
      accounts: {
        photosOf: async (id) => rows.get(id) ?? [],
        remove: async (id) => {
          if (!rowsCanBeRemoved) throw new Error("D1 につながらない");
          rows.delete(id);
        },
      },
      sessions: { end: async (token) => void sessions.delete(token) },
      photoStorage: { remove: async (keys) => keys.forEach((key) => files.delete(key)) },
    });
    return { remove, left: () => ({ people: rows.size, files: [...files], sessions: sessions.size }) };
  };

  it("removes the rows, both sizes of each photo, and the session", async () => {
    const { remove, left } = book(true);
    await remove(ME, TOKEN);
    expect(left()).toEqual({ people: 0, files: ["someone-else"], sessions: 0 });
  });

  it("keeps the photos when the rows could not be removed", async () => {
    const { remove, left } = book(false);
    await expect(remove(ME, TOKEN)).rejects.toThrow("D1 につながらない");
    expect(left()).toEqual({ people: 1, files: ["a", "a-s", "someone-else"], sessions: 0 });
  });
});
