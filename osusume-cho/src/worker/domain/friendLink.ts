import type { FriendId, FriendToken } from "./ids";
import type { Timestamp } from "./time";
import { type ParsedBy, text } from "./values";

export const linkName = text("友達の名前", 40, { min: 1 });
export type LinkName = ParsedBy<typeof linkName>;

interface Link {
  readonly id: FriendId;
  readonly name: LinkName;
  readonly token: FriendToken;
  readonly createdAt: Timestamp;
}
export interface LiveLink extends Link {
  readonly revokedAt: null;
}
export interface RevokedLink extends Link {
  readonly revokedAt: Timestamp;
}
export type FriendLink = LiveLink | RevokedLink;

/** 止める。作り直す（新しいトークンにする） */
export const LINK_ACTIONS = ["revoke", "reissue"] as const;
export type LinkAction = (typeof LINK_ACTIONS)[number];
