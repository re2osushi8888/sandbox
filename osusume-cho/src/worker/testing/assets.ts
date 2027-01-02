/** 静的な index.html の代わり。本物の静的配信が付けるヘッダーもまねる */
export const SHELL = '<!doctype html><html><head><meta name="robots" content="noindex" /><meta name="referrer" content="no-referrer" /></head><body><div id="root"></div></body></html>';

export const fakeAssets = {
  fetch: async () => new Response(SHELL, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate", ETag: '"shell"' } }),
} as unknown as Fetcher;
