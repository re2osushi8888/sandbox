import { type Context, Hono } from "hono";
import type { Invitation as InvitationJson, InvitationsResponse, JoinResponse, NewInvitation } from "../../shared/types";
import { InvitationId, InvitationToken } from "../domain/ids";
import { type Invitation, inviteName, mayInvite } from "../domain/invitation";
import type { InvitationsPort } from "../ports/invitations";
import type { SessionsPort } from "../ports/login";
import type { Now } from "../ports/system";
import type { cancelInvitation, issueInvitation } from "../usecases/invitations";
import { onlyField, readBody } from "./body";
import type { AppEnv } from "./env";
import { failed } from "./failure";
import { deviceToken } from "./session";

// 本物より長ければ、どれも使えない招待。Cookie に入れて持ち回る（http/google.ts）ので、長さだけ切る
const TOKEN_MAX = 100;
/** 登録しに来た人の招待（?invite=… か、URL に残さないときは X-Invitation）。どのログイン方法も、これで受け取る。付いていなければ null */
export const givenInvitation = (c: Context): InvitationToken | null => {
  const raw = c.req.query("invite") ?? c.req.header("X-Invitation");
  return raw === undefined ? null : InvitationToken(raw.slice(0, TOKEN_MAX));
};

const parseName = onlyField("name", inviteName, { kind: "empty", label: "メモ" });
const toJson = ({ id, name, createdAt, expiresAt, usedAt }: Invitation): InvitationJson => ({ id, name, createdAt, expiresAt, usedAt });

/** /api/owner/invitations。この帳面の持ち主だけ */
export function invitationRoutes({ list, issue, cancel }: {
  list: InvitationsPort["list"];
  issue: ReturnType<typeof issueInvitation>;
  cancel: ReturnType<typeof cancelInvitation>;
}) {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    if (!mayInvite(c.get("userId"))) return failed(c, { kind: "forbidden" });
    await next();
  });

  app.get("/", async (c) => c.json<InvitationsResponse>({ invitations: (await list(c.get("userId"))).map(toJson) }));

  app.post("/", async (c) => {
    const name = await readBody(c, parseName);
    if (!name.ok) return failed(c, name.error);
    const { invitation, token } = await issue(c.get("userId"), name.value);
    return c.json<NewInvitation>({ ...toJson(invitation), token }, 201, { "Cache-Control": "no-store" });
  });

  app.delete("/:id", async (c) => {
    const cancelled = await cancel(c.get("userId"), InvitationId(c.req.param("id")));
    return cancelled.ok ? c.json({ ok: true }) : failed(c, cancelled.error);
  });

  return app;
}

/** /api/join。招待を開いた人に見せるもの。使えない招待は、理由を言わずに同じ 404 */
export function joinRoutes({ findLive, findSession, now }: { findLive: InvitationsPort["findLive"]; findSession: SessionsPort["find"]; now: Now }) {
  const app = new Hono<AppEnv>();

  const answer = async (c: Context<AppEnv>, token: InvitationToken) => {
    c.header("Cache-Control", "no-store");
    const device = deviceToken(c);
    // 招待が使えるかどうかより先。登録した本人がもう一度開いたときも、ここに来る
    if (device && (await findSession(device, now()))) return c.json<JoinResponse>({ loggedIn: true });
    const invitation = await findLive(token, now());
    return invitation ? c.json<JoinResponse>({ loggedIn: false, from: invitation.from }) : failed(c, { kind: "dead_link" });
  };

  app.get("/", (c) => answer(c, givenInvitation(c) ?? InvitationToken("")));
  app.get("/:token", (c) => answer(c, InvitationToken(c.req.param("token"))));

  return app;
}
