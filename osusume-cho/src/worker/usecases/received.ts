import type { DeadLink } from "../domain/errors";
import type { FriendId, FriendToken, PhotoId, UserId } from "../domain/ids";
import type { StoredPhoto } from "../domain/photo";
import { inListOrder, onePerSender, type ReceivedBook, receivedBook } from "../domain/receivedBook";
import { err, ok, type Result } from "../domain/result";
import type { ReceivedPort } from "../ports/received";
import type { SharedBookPort } from "../ports/sharedBook";
import type { Now } from "../ports/system";

/** 友達のリンクを開いた。自分のリンクは覚えない（何もしないで成功） */
export const receiveLink =
  ({ received, read, now }: { received: Pick<ReceivedPort, "linkByToken" | "save">; read: SharedBookPort["read"]; now: Now }) =>
  async (viewer: UserId, token: FriendToken): Promise<Result<null, DeadLink>> => {
    const link = await received.linkByToken(token);
    if (!link) return err({ kind: "dead_link" });
    if (link.senderId === viewer) return ok(null);
    const book = await read(link.senderId);
    await received.save(viewer, { ...link, token, now: now(), seen: book.places.map((place) => place.id) });
    return ok(null);
  };

/** 受け取った帳面の一覧。数・写真・名前は、毎回いまの見え方から作る */
export const listReceived =
  ({ received, read }: { received: Pick<ReceivedPort, "live">; read: SharedBookPort["read"] }) =>
  async (viewer: UserId): Promise<ReceivedBook[]> => {
    const links = onePerSender(await received.live(viewer));
    const books = await Promise.all(
      links.map(async (link) => {
        const { ownerName, places } = await read(link.senderId);
        return receivedBook(link, ownerName, places);
      }),
    );
    return inListOrder(books);
  };

/** 受け取った帳面の1件。自分が受け取っていない・もう使えないものは、どちらも dead_link */
export const receivedLink =
  ({ received }: { received: Pick<ReceivedPort, "live"> }) =>
  async (viewer: UserId, id: FriendId) => {
    const link = (await received.live(viewer)).find((l) => l.linkId === id);
    return link ? ok(link) : err<DeadLink>({ kind: "dead_link" });
  };

export const receivedPhoto =
  ({ received, findPhoto }: { received: Pick<ReceivedPort, "live">; findPhoto: SharedBookPort["findPhoto"] }) =>
  async (viewer: UserId, id: FriendId, photoId: PhotoId): Promise<StoredPhoto | null> => {
    const link = await receivedLink({ received })(viewer, id);
    return link.ok ? findPhoto(link.value.senderId, photoId) : null;
  };
