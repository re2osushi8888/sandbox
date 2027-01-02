import { type Context, Hono } from "hono";
import type { BookResponse } from "../../shared/types";
import type { AppEnv } from "./env";
import { isKnownEnv } from "./guard";

/** 最初に見える写真の数（画面の PlaceThumb が、先に読む数） */
const FIRST_PHOTOS = 3;

/** <script> の中に置ける JSON。"</script>" で閉じられず、U+2028 / U+2029 も文字のまま出さない */
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

const photoLinks = (base: string, { places }: BookResponse) =>
  places
    .slice(0, FIRST_PHOTOS)
    .flatMap((p) => p.photoIds.slice(0, 1))
    .map((id) => `<link rel="preload" as="image" href="${base}/photos/${encodeURIComponent(id)}?size=small">`)
    .join("");

/**
 * 送られたリンクの画面（/l/:token、/b/:token）の HTML に、最初の返事を入れて返す。
 * book は JSON の経路と同じ関数を渡す（何が見えるかを、ここでは決めない）。見せられないリンクは null で、素の HTML のまま
 */
export function sharedPageRoutes({ shell, listBook, friendBook }: {
  /** 静的な index.html */
  shell: (url: string) => Promise<Response>;
  listBook: (token: string) => Promise<BookResponse | null>;
  friendBook: (token: string) => Promise<BookResponse | null>;
}) {
  const page = async (c: Context<AppEnv>, kind: "l" | "b", load?: (token: string) => Promise<BookResponse | null>) => {
    const asset = await shell(c.req.url);
    const headers = new Headers(asset.headers);
    // 中身の入った HTML は、どこにも残さない。素の HTML も同じ答え方にする
    headers.set("Cache-Control", "no-store");
    for (const name of ["ETag", "Last-Modified", "Content-Length"]) headers.delete(name);

    const token = c.req.param("token");
    let book: BookResponse | null = null;
    // 読めなくても画面は出す（画面が自分で取り直して、失敗を知らせる）
    if (load && token && isKnownEnv(c.env)) book = await load(token).catch((error: unknown) => (console.error(error), null));
    if (!book) return new Response(asset.body, { status: asset.status, headers });

    const head = photoLinks(`/api/${kind}/${encodeURIComponent(token!)}`, book);
    const data = `<script type="application/json" id="first-data">${scriptJson(book)}</script>`;
    // 置き換え先は関数で渡す（文字列だと、場所の名前の "$&" などが展開される）
    const html = (await asset.text()).replace("</head>", () => `${head}</head>`).replace("</body>", () => `${data}</body>`);
    return new Response(html, { status: asset.status, headers });
  };

  return new Hono<AppEnv>()
    .get("/l/:token", (c) => page(c, "l", listBook))
    .get("/l/:token/", (c) => page(c, "l", listBook))
    .get("/b/:token", (c) => page(c, "b", friendBook))
    .get("/b/:token/", (c) => page(c, "b", friendBook))
    // これより深い URL や token の無い URL も、いままでどおり画面を返す（画面が「見つからない」を出す）
    .get("/l/", (c) => page(c, "l"))
    .get("/b/", (c) => page(c, "b"))
    .get("/l/:token/:rest{.+}", (c) => page(c, "l"))
    .get("/b/:token/:rest{.+}", (c) => page(c, "b"));
}
