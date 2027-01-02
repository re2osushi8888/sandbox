import type { ListId, PhotoId, UserId } from "../domain/ids";
import type { StoredPhoto } from "../domain/photo";
import type { SharedBook, SharedListBook } from "../domain/sharedBook";

/** 友達に見えるものだけを読む口。見せてよいかの条件（SQL）は、この実装の中に1か所だけ書く */
export interface SharedBookPort {
  readonly read: (owner: UserId) => Promise<SharedBook>;
  /** 無い写真と、友達に見えない場所の写真は、どちらも null */
  readonly findPhoto: (owner: UserId, id: PhotoId) => Promise<StoredPhoto | null>;
  /** リスト1つ分。無いリストと、見える場所が1つも無いリストは、どちらも null */
  readonly readList: (owner: UserId, listId: ListId) => Promise<SharedListBook | null>;
  /** findPhoto に加えて、そのリストに入っている場所の写真だけ */
  readonly findListPhoto: (owner: UserId, listId: ListId, id: PhotoId) => Promise<StoredPhoto | null>;
}
