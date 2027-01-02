import { expect, it } from "vitest";
import type { GoogleProfile } from "../domain/google";
import { InvitationToken, SessionToken, UserId } from "../domain/ids";
import { importedName, type Stage } from "../domain/login";
import { ok } from "../domain/result";
import { Timestamp } from "../domain/time";
import { userOfGoogle } from "./google";
import { admit } from "./invitations";

const DEVICE = SessionToken("device");
const now = () => Timestamp(new Date("2026-01-01T00:00:00Z"));
const profile = (sub: string): GoogleProfile => ({ sub, name: importedName("はな"), email: null, picture: null });

/** linked は、Google の番号と人の対応。loggedIn は、このブラウザでログインしている人。invite は、持ってきた招待（使えるのは "good" だけ） */
async function enter({ linked = {}, loggedIn, claimed, invite, stage = "local" }: { invite?: string; linked?: Record<string, string>; loggedIn?: string; claimed?: string; stage?: Stage }) {
  const people = new Map(Object.entries(linked).map(([sub, id]) => [sub, UserId(id)]));
  const user = await userOfGoogle({
    googleAccounts: {
      find: async ({ sub }) => people.get(sub) ?? null,
      link: async (id, { sub }) => {
        if ([...people.values()].includes(id)) return "already_linked";
        people.set(sub, id);
        return "linked";
      },
      add: async (_, id, { sub }) => ok(people.set(sub, id).get(sub)!),
    },
    sessions: { find: async (token) => (loggedIn ? { token, userId: UserId(loggedIn), expiresAt: now() } : null) },
    claimable: async (invitation) => (claimed && invitation === null ? UserId(claimed) : null),
    admit: admit({ invitations: { findLive: async (token) => (token === "good" ? { opens: "new_book", from: importedName("") } : null) }, stage, now }),
    newId: () => "new",
    now,
  })(profile("g-1"), DEVICE, invite === undefined ? null : InvitationToken(invite));
  return user.ok ? user.value : user.error.kind;
}

it.each([
  ["a known account, whoever is logged in", { linked: { "g-1": "hana" }, loggedIn: "taro" }, "hana"],
  ["a known account, once published", { linked: { "g-1": "hana" }, stage: "production" as const }, "hana"],
  ["the person logged in, before the unclaimed book", { loggedIn: "taro", claimed: "owner" }, "taro"],
  ["the person logged in, once published", { loggedIn: "taro", stage: "production" as const }, "taro"],
  ["the unclaimed book", { claimed: "owner" }, "owner"],
  ["a new person when the one logged in has another account", { linked: { "g-2": "taro" }, loggedIn: "taro" }, "new"],
  ["a new person", {}, "new"],
  ["nobody new, once published", { stage: "production" as const }, "signup_closed"],
  ["a new person with an invitation, once published", { stage: "production" as const, invite: "good" }, "new"],
  ["nobody new with a dead invitation", { stage: "production" as const, invite: "bad" }, "dead_link"],
  ["a new person, not the unclaimed book, with an invitation", { claimed: "owner", invite: "good" }, "new"],
  ["a known account, whatever the invitation", { linked: { "g-1": "hana" }, stage: "production" as const, invite: "bad" }, "hana"],
])("enters as %s", async (_, situation, who) => {
  expect(await enter(situation)).toBe(who);
});
