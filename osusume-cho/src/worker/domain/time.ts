import type { Brand } from "./ids";

/** UTC の ISO 8601（ミリ秒まで）。桁がそろっているので、文字のまま前後を比べられる */
export type Timestamp = Brand<string, "Timestamp">;
export const Timestamp = (at: Date) => at.toISOString() as Timestamp;

export const MINUTE = 60_000;
export const DAY = 86_400_000;
/** 前にずらすときは負の数を渡す */
export const shift = (at: Timestamp, ms: number): Timestamp => Timestamp(new Date(Date.parse(at) + ms));
