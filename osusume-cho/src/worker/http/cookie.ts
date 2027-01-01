import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

const isHttps = (c: Context) => new URL(c.req.url).protocol === "https:";

/**
 * ログインに使う、画面のスクリプトから読めない Cookie。
 * https の名前に付ける __Host- は、ほかのサブドメインから偽の値を入れられないようにする。ローカルの http では使えない
 */
export function privateCookie({ https, http, maxAge }: { https: `__Host-${string}`; http: string; maxAge: number }) {
  const nameFor = (c: Context) => (isHttps(c) ? https : http);
  return {
    /** 無いときも空のときも null */
    read: (c: Context) => getCookie(c, nameFor(c)) || null,
    give: (c: Context, value: string) => setCookie(c, nameFor(c), value, { httpOnly: true, sameSite: "Lax", secure: isHttps(c), path: "/", maxAge }),
    drop: (c: Context) => void deleteCookie(c, nameFor(c), { path: "/", secure: isHttps(c) }),
  };
}
