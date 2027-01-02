import { Hono } from "hono";
import { UserId } from "../domain/ids";
import { err, ok } from "../domain/result";
import { readBody } from "./body";
import type { AppEnv } from "./env";
import { failed } from "./failure";
import type { Enter } from "./session";

const parse = (body: unknown) => {
  const user = (body as { user?: unknown } | null)?.user;
  return user === 1 || user === 2 || user === 3 ? ok(user) : err({ kind: "bad_shape", label: "リクエスト" } as const);
};

/** /api/auth/test。開発サーバーで、TEST_LOGIN=1 のときだけつなぐ（wiring/login.ts） */
export function testLoginRoutes({ ensure, enter }: { ensure: () => Promise<void>; enter: Enter }) {
  return new Hono<AppEnv>().post("/", async (c) => {
    const user = await readBody(c, parse);
    if (!user.ok) return failed(c, user.error);
    await ensure();
    await enter(c, UserId(`test-user-${user.value}`));
    return c.json({ ok: true });
  });
}
