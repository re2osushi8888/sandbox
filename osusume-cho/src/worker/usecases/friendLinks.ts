import { found, type NotFound } from "../domain/errors";
import type { FriendLink, LinkAction, LinkName, LiveLink } from "../domain/friendLink";
import { FriendId, FriendToken, type UserId } from "../domain/ids";
import type { Result } from "../domain/result";
import type { FriendLinksPort } from "../ports/friendLinks";
import type { NewId, NewToken, Now } from "../ports/system";

export const addLink =
  ({ links, newId, newToken, now }: { links: Pick<FriendLinksPort, "add">; newId: NewId; newToken: NewToken; now: Now }) =>
  async (owner: UserId, name: LinkName): Promise<LiveLink> => {
    const link: LiveLink = { id: FriendId(newId()), name, token: FriendToken(newToken()), createdAt: now(), revokedAt: null };
    await links.add(owner, link);
    return link;
  };

export const changeLink =
  ({ links, newToken, now }: { links: Pick<FriendLinksPort, "revoke" | "reissue">; newToken: NewToken; now: Now }) =>
  async (owner: UserId, id: FriendId, action: LinkAction): Promise<Result<FriendLink, NotFound<"friend">>> => {
    const link = action === "revoke" ? await links.revoke(owner, id, now()) : await links.reissue(owner, id, FriendToken(newToken()));
    return found("friend", link);
  };
