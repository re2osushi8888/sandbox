import type { PlaceId, UserId } from "../domain/ids";
import type { StoredPhoto } from "../domain/photo";
import type { DetailsChange, Place, TagKind, Want, WentPrivate } from "../domain/place";
import type { Question } from "../domain/question";

export interface PlacesPort {
  /** 行った日（無ければ作った日）の新しい順 */
  readonly list: (owner: UserId) => Promise<Place[]>;
  readonly find: (owner: UserId, id: PlaceId) => Promise<Place | null>;
  /** 公開された場所は渡せない */
  readonly add: (owner: UserId, place: Want | WentPrivate) => Promise<void>;
  /** 質問への回答を、質問した人の「行きたい」に足す。数えるのと足すのは1文なので、同時に来ても ANSWER_LIMIT を超えない */
  readonly addAnswer: (question: Pick<Question, "id" | "owner">, place: Want) => Promise<"added" | "full">;
  /**
   * 友達の場所（source）の写しを「行きたい」に足し、その id を返す。前に足してあれば、何も足さずにそのときの id を返す。
   * 確かめるのと足すのは1回の書き込みなので、同時に来ても2つにならない
   */
  readonly addCopy: (viewer: UserId, place: Want, source: PlaceId) => Promise<PlaceId>;
  /** 写しがまだ帳面にある、元の場所の id。元がいま見えるか・残っているかは確かめない（確かめると、隠したことが伝わる） */
  readonly copiedSources: (viewer: UserId) => Promise<PlaceId[]>;
  /**
   * 中身と状態を、途中までの保存を残さずに書く。move が null なら、状態と公開範囲には触らない。
   * move があれば、いまの状態と公開範囲が from のままのときだけ全部書き、違えば何も書かずに stale。
   * 「行きたい」に移すと、リストからも外れる
   */
  readonly update: (owner: UserId, id: PlaceId, change: { readonly details: DetailsChange; readonly move: { readonly from: Place; readonly to: Place } | null }) => Promise<"saved" | "stale">;
  /** 消した場所にあった写真を返す（中身は呼んだ側が消す）。無ければ null */
  readonly remove: (owner: UserId, id: PlaceId) => Promise<StoredPhoto[] | null>;
  /** 使っているタグと件数。多い順 */
  readonly countTags: (owner: UserId) => Promise<{ readonly kind: TagKind; readonly name: string; readonly count: number }[]>;
}
