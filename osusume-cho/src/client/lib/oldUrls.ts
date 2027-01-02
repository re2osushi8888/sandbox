import type { ParamChanges } from "./nav";

/** 前にあったタブ（行きたい・設定）の URL を、いまの場所に直す。直すものが無ければ null */
export function upgradeOldTab(params: URLSearchParams): ParamChanges | null {
  const tab = params.get("tab");
  if (tab === "want") return { tab: null, st: "want", l: null, wq: null, wpf: null, wa: null, wg: null, ws: null, wv: null };
  if (tab === "settings") return { tab: null, set: "1" };
  return null;
}

if (import.meta.vitest) {
  const { expect, it } = import.meta.vitest;

  it("sends the old 行きたい and 設定 tabs to their new places", () => {
    expect(upgradeOldTab(new URLSearchParams("tab=want"))).toMatchObject({ tab: null, st: "want" });
    expect(upgradeOldTab(new URLSearchParams("tab=settings"))).toEqual({ tab: null, set: "1" });
    expect(upgradeOldTab(new URLSearchParams("tab=friends"))).toBeNull();
    expect(upgradeOldTab(new URLSearchParams(""))).toBeNull();
  });
}
