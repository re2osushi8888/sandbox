declare const brand: unique symbol;
/** 中身は同じ型でも、取り違えるとコンパイルが通らないようにする印 */
export type Brand<T, Name extends string> = T & { readonly [brand]: Name };

// id とトークンは中身の決まりが無いただの文字なので、外から来た値に印を付けるだけでよい。
// あるかどうか、自分のものかどうかは、持ち主と一緒に探して初めて分かる

export type UserId = Brand<string, "UserId">;
export const UserId = (raw: string) => raw as UserId;
export type PlaceId = Brand<string, "PlaceId">;
export const PlaceId = (raw: string) => raw as PlaceId;
export type PhotoId = Brand<string, "PhotoId">;
export const PhotoId = (raw: string) => raw as PhotoId;
export type ListId = Brand<string, "ListId">;
export const ListId = (raw: string) => raw as ListId;
export type FriendId = Brand<string, "FriendId">;
export const FriendId = (raw: string) => raw as FriendId;
export type QuestionId = Brand<string, "QuestionId">;
export const QuestionId = (raw: string) => raw as QuestionId;

/** /b/:token */
export type FriendToken = Brand<string, "FriendToken">;
export const FriendToken = (raw: string) => raw as FriendToken;
/** /l/:token */
export type ListToken = Brand<string, "ListToken">;
export const ListToken = (raw: string) => raw as ListToken;
/** /q/:token */
export type QuestionToken = Brand<string, "QuestionToken">;
export const QuestionToken = (raw: string) => raw as QuestionToken;
/** Cookie に入れる値そのもの。保存するのはハッシュだけ（io が変える） */
export type SessionToken = Brand<string, "SessionToken">;
export const SessionToken = (raw: string) => raw as SessionToken;

export type InvitationId = Brand<string, "InvitationId">;
export const InvitationId = (raw: string) => raw as InvitationId;
/** /join/:token。保存するのはハッシュだけ（io が変える） */
export type InvitationToken = Brand<string, "InvitationToken">;
export const InvitationToken = (raw: string) => raw as InvitationToken;
