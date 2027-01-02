import { Hono } from "hono";
import { givenLoginId, givenPassword, loginId, newPassword, NO_PASSWORD } from "../domain/password";
import { err, ok } from "../domain/result";
import type { changePassword, checkLogin, signUp } from "../usecases/password";
import { fieldsOf, readBody } from "./body";
import type { AppEnv } from "./env";
import { failed } from "./failure";
import { givenInvitation } from "./invitations";
import { deviceToken, type Enter, type RequireUser } from "./session";

const signupFields = fieldsOf({ id: loginId, password: newPassword });
const parseSignup = (body: unknown) => {
  const fields = signupFields(body);
  if (!fields.ok) return fields;
  const { id, password } = fields.value;
  return id && password ? ok({ loginId: id, password }) : err({ kind: "empty", label: "IDとパスワード" });
};

const loginFields = fieldsOf({ id: givenLoginId, password: givenPassword });
const parseLogin = (body: unknown) => {
  const fields = loginFields(body);
  if (!fields.ok) return fields;
  const { id, password } = fields.value;
  return id && password ? ok({ loginId: id, password }) : err({ kind: "empty", label: "IDとパスワード" });
};

const changeFields = fieldsOf({ id: loginId, current: givenPassword, password: newPassword });
const parseChange = (body: unknown) => {
  const fields = changeFields(body);
  if (!fields.ok) return fields;
  const { id = null, current = NO_PASSWORD, password } = fields.value;
  return password ? ok({ loginId: id, current, password }) : err({ kind: "empty", label: "新しいパスワード" });
};

/** /api/auth/password */
export function passwordRoutes({ signupOpen, register, check, change, enter, requireUser }: {
  signupOpen: boolean;
  register: ReturnType<typeof signUp>;
  check: ReturnType<typeof checkLogin>;
  change: ReturnType<typeof changePassword>;
  enter: Enter;
  requireUser: RequireUser;
}) {
  const app = new Hono<AppEnv>();

  app.post("/signup", async (c) => {
    const invitation = givenInvitation(c);
    if (!signupOpen && invitation === null) return failed(c, { kind: "signup_closed" });
    const input = await readBody(c, parseSignup);
    if (!input.ok) return failed(c, input.error);
    const user = await register(input.value, invitation);
    if (!user.ok) return failed(c, user.error);
    await enter(c, user.value);
    return c.json({ ok: true }, 201);
  });

  app.post("/login", async (c) => {
    const input = await readBody(c, parseLogin);
    if (!input.ok) return failed(c, input.error);
    const user = await check(input.value);
    if (!user.ok) return failed(c, user.error);
    await enter(c, user.value);
    return c.json({ ok: true });
  });

  app.put("/", requireUser, async (c) => {
    const input = await readBody(c, parseChange);
    if (!input.ok) return failed(c, input.error);
    const changed = await change(c.get("userId"), deviceToken(c), input.value);
    return changed.ok ? c.json({ ok: true }) : failed(c, changed.error);
  });

  return app;
}
