import type { Timestamp } from "../domain/time";

export type Now = () => Timestamp;
export type NewId = () => string;
/** 192 ビットの乱数（URL にそのまま入れられる文字） */
export type NewToken = () => string;
/** 外への通信。テストでは偽物を渡す */
export type Fetcher = typeof fetch;
