import { err, ok } from "../domain/result";
import type { MapsLinksPort } from "../ports/search";
import type { Fetcher } from "../ports/system";

/** 短いリンクを1つ辿る。自動では辿らせない（行き先を確かめる前に取りに行かないため） */
export const googleLinks = (fetcher: Fetcher): MapsLinksPort => ({
  nextHop: async (url) => {
    let res: Response;
    try {
      res = await fetcher(url, { redirect: "manual", signal: AbortSignal.timeout(8_000) });
    } catch (error) {
      console.error("Google マップのリンクを辿れませんでした", error);
      return err({ kind: "map_unavailable" });
    }
    await res.body?.cancel();
    const location = res.headers.get("Location");
    return ok(res.status >= 300 && res.status < 400 && location && URL.canParse(location, url) ? new URL(location, url) : null);
  },
});
