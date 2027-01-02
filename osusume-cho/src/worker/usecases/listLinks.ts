import { type DeadLink, found, type NotFound } from "../domain/errors";
import { type ListId, ListToken, type UserId } from "../domain/ids";
import type { ListLink } from "../domain/listLink";
import { err, ok, type Result } from "../domain/result";
import type { SharedListBook } from "../domain/sharedBook";
import type { ListLinksPort } from "../ports/listLinks";
import type { ListsPort } from "../ports/lists";
import type { SharedBookPort } from "../ports/sharedBook";
import type { NewToken, Now } from "../ports/system";

/** リンクを出す。もうあれば同じリンク */
export const shareList =
  ({ links, newToken, now }: { links: Pick<ListLinksPort, "create">; newToken: NewToken; now: Now }) =>
  async (owner: UserId, id: ListId): Promise<Result<ListLink, NotFound<"list">>> =>
    found("list", await links.create(owner, id, ListToken(newToken()), now()));

export const unshareList =
  ({ links, lists }: { links: Pick<ListLinksPort, "remove">; lists: Pick<ListsPort, "find"> }) =>
  async (owner: UserId, id: ListId): Promise<Result<null, NotFound<"list">>> => {
    const list = found("list", await lists.find(owner, id));
    if (!list.ok) return list;
    await links.remove(owner, id);
    return ok(null);
  };

/** リンクから見えるもの。止めた・無い・見える場所が1つも無い、は区別しない */
export const openListLink =
  ({ links, readList }: { links: Pick<ListLinksPort, "targetOf">; readList: SharedBookPort["readList"] }) =>
  async (token: ListToken): Promise<Result<{ owner: UserId; book: SharedListBook }, DeadLink>> => {
    const target = await links.targetOf(token);
    const book = target && (await readList(target.owner, target.listId));
    return target && book ? ok({ owner: target.owner, book }) : err({ kind: "dead_link" });
  };
