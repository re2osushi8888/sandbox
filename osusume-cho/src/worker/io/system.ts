import { Timestamp } from "../domain/time";
import type { NewId, NewToken, Now } from "../ports/system";
import { toBase64url } from "./base64url";

export const now: Now = () => Timestamp(new Date());
export const newId: NewId = () => crypto.randomUUID();
/** 192 ビット（要件は 128 ビット以上） */
export const newToken: NewToken = () => toBase64url(crypto.getRandomValues(new Uint8Array(24)));
