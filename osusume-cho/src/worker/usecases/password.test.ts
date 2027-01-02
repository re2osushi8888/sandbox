import { describe, expect, it } from "vitest";
import { InvitationToken, SessionToken, UserId } from "../domain/ids";
import type { Credential, GivenLoginId, GivenPassword, LoginId, NewPassword, PasswordHash } from "../domain/password";
import { importedName, type Stage } from "../domain/login";
import { Timestamp } from "../domain/time";
import { admit } from "./invitations";
import { changePassword, checkLogin, signUp } from "./password";

const ME = UserId("me");
const HERE = SessionToken("here");
const THERE = SessionToken("there");
const HANA = "hana" as LoginId;
const given = (raw: string) => raw as GivenPassword;
const chosen = (raw: string) => raw as NewPassword;

/** ハッシュは「#」を付けるだけ。checked は、確かめる計算をした相手（null は、いない人） */
function memory(credentials: Credential[] = [{ userId: ME, loginId: HANA, hash: "#right" as PasswordHash }]) {
  const tries = new Map<GivenLoginId, { count: number; since: Timestamp }>();
  let clock = "2026-01-01T00:00:00Z";
  const sessions = new Set([HERE, THERE]);
  const checked: (string | null)[] = [];
  const attach = async (credential: Credential) => {
    if (credentials.some(({ loginId }) => loginId === credential.loginId)) return "login_id_taken" as const;
    credentials.push(credential);
    return "registered" as const;
  };
  const io = {
    credentials: {
      findByLoginId: async (id: GivenLoginId) => credentials.find(({ loginId }) => loginId === id) ?? null,
      findByUser: async (id: UserId) => credentials.find(({ userId }) => userId === id) ?? null,
      register: async (_: unknown, credential: Credential) => attach(credential),
      attach,
      changeHash: async (id: UserId, hash: PasswordHash) => void credentials.splice(0, credentials.length, ...credentials.map((c) => (c.userId === id ? { ...c, hash } : c))),
    },
    attempts: {
      count: async (id: GivenLoginId, { since, now }: { since: Timestamp; now: Timestamp }) => {
        const before = tries.get(id);
        const entry = before && before.since > since ? { ...before, count: before.count + 1 } : { count: 1, since: now };
        tries.set(id, entry);
        return entry.count;
      },
      clear: async (id: GivenLoginId) => void tries.delete(id),
    },
    passwords: {
      hash: async (password: NewPassword) => `#${password}` as PasswordHash,
      verify: async (password: GivenPassword, hash: PasswordHash | null) => {
        checked.push(hash);
        return hash === `#${password}`;
      },
    },
    sessions: {
      endOthers: async (_: UserId, keep: SessionToken | null) => [...sessions].filter((token) => token !== keep).forEach((token) => sessions.delete(token)),
    },
    now: () => Timestamp(new Date(clock)),
  };
  return { io, checked, credentials, sessions: () => [...sessions], setClock: (iso: string) => void (clock = iso) };
}

describe("signUp", () => {
  const GOOD = InvitationToken("good");
  const FIRST = InvitationToken("first");
  /** 使える招待は、ふつうの GOOD と、持ち主の帳面を開く FIRST だけ */
  const findLive = async (token: InvitationToken) => (token === GOOD || token === FIRST ? { opens: token === FIRST ? ("owner_book" as const) : ("new_book" as const), from: importedName("") } : null);
  const register = (claimed: UserId | null, stage: Stage = "local") => {
    const { io } = memory();
    const signup = signUp({ ...io, admit: admit({ invitations: { findLive }, stage, now: io.now }), claimable: async (invitation) => (invitation === null ? claimed : null), newId: () => "new" });
    return (input: Parameters<typeof signup>[0], invitation: InvitationToken | null = null) => signup(input, invitation);
  };

  it("gives the unclaimed book to the person, or else starts a new one", async () => {
    expect(await register(UserId("owner"))({ loginId: "taro" as LoginId, password: chosen("password") })).toEqual({ ok: true, value: "owner" });
    expect(await register(null)({ loginId: "taro" as LoginId, password: chosen("password") })).toEqual({ ok: true, value: "new" });
    expect(await register(null)({ loginId: HANA, password: chosen("password") })).toEqual({ ok: false, error: { kind: "login_id_taken" } });
  });

  it("needs a live invitation once published, and opens the owner's book only with the first one", async () => {
    const published = register(null, "production");
    const input = { loginId: "taro" as LoginId, password: chosen("password") };
    expect(await published(input)).toEqual({ ok: false, error: { kind: "signup_closed" } });
    expect(await published(input, InvitationToken("bad"))).toEqual({ ok: false, error: { kind: "dead_link" } });
    expect(await published(input, GOOD)).toEqual({ ok: true, value: "new" });
    expect(await register(null, "production")(input, FIRST)).toEqual({ ok: true, value: "owner" });
  });

  it("says nothing about a taken ID to someone without a live invitation", async () => {
    const taken = { loginId: HANA, password: chosen("password") };
    expect(await register(null, "production")(taken, InvitationToken("bad"))).toEqual({ ok: false, error: { kind: "dead_link" } });
  });
});

describe("checkLogin", () => {
  it("does the same work for an unknown ID as for a wrong password", async () => {
    const { io, checked } = memory();
    const check = checkLogin(io);
    const wrong = { ok: false, error: { kind: "wrong_login" } };
    expect(await check({ loginId: HANA, password: given("wrong") })).toEqual(wrong);
    expect(await check({ loginId: "nobody" as LoginId, password: given("wrong") })).toEqual(wrong);
    expect(checked).toEqual(["#right", null]);
  });

  it("stops at the 11th try even with the right password, and starts over after a success", async () => {
    const { io } = memory();
    const check = checkLogin(io);
    const tryWith = async (password: string, times: number) => {
      for (let i = 0; i < times; i++) await check({ loginId: HANA, password: given(password) });
    };
    await tryWith("wrong", 9);
    expect(await check({ loginId: HANA, password: given("right") })).toEqual({ ok: true, value: "me" });
    await tryWith("wrong", 10);
    expect(await check({ loginId: HANA, password: given("right") })).toEqual({ ok: false, error: { kind: "too_many_attempts" } });
  });

  it("stays closed for 15 minutes from the first try", async () => {
    const { io, setClock } = memory();
    const check = checkLogin(io);
    for (let i = 0; i < 10; i++) await check({ loginId: HANA, password: given("wrong") });
    setClock("2026-01-01T00:14:59Z");
    expect(await check({ loginId: HANA, password: given("right") })).toEqual({ ok: false, error: { kind: "too_many_attempts" } });
    setClock("2026-01-01T00:15:00Z");
    expect(await check({ loginId: HANA, password: given("right") })).toEqual({ ok: true, value: "me" });
  });
});

describe("changePassword", () => {
  it("ends the sessions on other devices only when the password changed", async () => {
    const { io, credentials, sessions } = memory();
    const change = changePassword(io);
    expect(await change(ME, HERE, { loginId: null, current: given("wrong"), password: chosen("new-password") })).toEqual({ ok: false, error: { kind: "wrong_current_password" } });
    expect(await change(ME, HERE, { loginId: "other" as LoginId, current: given("right"), password: chosen("new-password") })).toEqual({ ok: false, error: { kind: "login_id_fixed" } });
    expect([credentials[0]!.hash, sessions()]).toEqual(["#right", ["here", "there"]]);

    expect(await change(ME, HERE, { loginId: null, current: given("right"), password: chosen("new-password") })).toEqual({ ok: true, value: null });
    expect([credentials[0]!.hash, sessions()]).toEqual(["#new-password", ["here"]]);
  });

  it("asks someone without a password to choose an ID too", async () => {
    const { io, credentials } = memory([]);
    const change = changePassword(io);
    expect(await change(ME, HERE, { loginId: null, current: given(""), password: chosen("new-password") })).toEqual({ ok: false, error: { kind: "empty", label: "ID" } });
    expect(await change(ME, HERE, { loginId: HANA, current: given(""), password: chosen("new-password") })).toEqual({ ok: true, value: null });
    expect(credentials).toEqual([{ userId: "me", loginId: "hana", hash: "#new-password" }]);
  });
});
