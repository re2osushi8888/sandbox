import type { Fetcher } from "../ports/system";

/** 組み立てに使う、外から渡されるもの。env と fetch に触ってよいのは wiring と io だけ */
export interface Outside {
  readonly env: Cloudflare.Env;
  readonly fetcher: Fetcher;
}
