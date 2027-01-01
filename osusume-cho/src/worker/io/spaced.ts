import type { Fetcher } from "../ports/system";

export const NOMINATIM_HOST = "nominatim.openstreetmap.org";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Nominatim への呼び出しを、順番に、間を空けて通す（利用ポリシーは1秒に1回まで）。
 * 待ち行列はこの isolate の中だけ。複数の Worker に広げるなら D1 の行で持つ必要がある
 */
export function spaced(fetcher: Fetcher, host: string = NOMINATIM_HOST, intervalMs = 1100): Fetcher {
  let tail: Promise<unknown> = Promise.resolve();
  let nextStart = 0;
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.host !== host) return fetcher(input, init);
    const turn = tail.then(async () => {
      const wait = nextStart - Date.now();
      if (wait > 0) await sleep(wait);
      nextStart = Date.now() + intervalMs;
    });
    tail = turn;
    return turn.then(() => fetcher(input, init));
  };
}
