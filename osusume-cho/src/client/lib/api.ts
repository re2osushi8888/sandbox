import type { AiEntriesResponse, ApiKey, ApiKeysResponse, NewApiKey, PhotoUsageResponse, Answer, AuthOptions, BookResponse, CopiesResponse, CopyResponse, FriendLink, FriendsResponse, InvitationsResponse, JoinResponse, ListLink, ListLinksResponse, ListsResponse, LocateResponse, Me, NewInvitation, NewPlace, OwnerPlace, OwnerPlacesResponse, PlaceCandidate, PlaceList, PlacePatch, PublicQuestion, Question, QuestionsResponse, ReceivedBooksResponse, ReceivedLinkResponse, SavedListResponse, SavedListsResponse, SearchResponse, ViewerResponse } from "../../shared/types";

import { currentLang, t } from "../i18n";

export type FailureKind = "network" | "not_found" | "owner_only" | "login" | "other";

export class ApiFailure extends Error {
  constructor(
    /** サーバーの文。無ければ空（画面には messageOf で出す） */
    message: string,
    readonly status: number,
    readonly kind: FailureKind,
  ) {
    super(message);
  }
}

/** ログインが切れたことを、画面の外枠（owner/session.tsx）に知らせる */
export const LOGIN_EVENT = "osusume:login";

function loginFailure(): ApiFailure {
  window.dispatchEvent(new Event(LOGIN_EVENT));
  return new ApiFailure("", 401, "login");
}

/** そのまま画面に出せる文か（not_found のような符号ではないか） */
const readable = (s: string) => !/^[a-z_]*$/.test(s);

async function failureOf(res: Response): Promise<ApiFailure> {
  let code = "";
  try {
    code = ((await res.json()) as { error?: string }).error ?? "";
  } catch {
    // 本文が JSON でなければ code は空のまま
  }
  if (res.status === 401) return loginFailure();
  if (res.status === 403 && code === "owner_only") return new ApiFailure("", 403, "owner_only");
  if (res.status === 404 && code === "not_found") return new ApiFailure("", 404, "not_found");
  return new ApiFailure(readable(code) ? code : "", res.status, "other");
}

/** サーバーに、失敗の文を英語で返してもらう。付けなければ日本語 */
const LANG_HEADER = "X-Osusume-Lang";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (currentLang() === "en") headers.set(LANG_HEADER, "en");
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiFailure("", 0, "network");
  }
  if (!res.ok) throw await failureOf(res);
  return (await res.json()) as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** 画面に出す文。文は出すときに作るので、言語を替えたあとも正しい（サーバーの文だけは、頼んだときの言語のまま） */
export function messageOf(error: unknown): string {
  if (!(error instanceof ApiFailure)) return t.errors.generic;
  switch (error.kind) {
    case "network":
      return t.errors.offline;
    case "not_found":
      return t.errors.notFound;
    case "owner_only":
      return t.errors.ownerOnly;
    case "login":
      return t.errors.login;
    case "other":
      return error.message || t.errors.generic;
  }
}

const O = "/api/owner";

const inviteQuery = (invite?: string) => (invite === undefined ? "" : `?invite=${encodeURIComponent(invite)}`);
/** 招待を URL に入れずに送る */
const withInvitation = (init: RequestInit, invite?: string): RequestInit => (invite === undefined ? init : { ...init, headers: { ...init.headers, "X-Invitation": invite } });

export const authApi = {
  options: () => request<AuthOptions>("/api/auth"),
  login: (id: string, password: string) => request<{ ok: true }>("/api/auth/password/login", json("POST", { id, password })),
  signup: (id: string, password: string, invite?: string) => request<{ ok: true }>("/api/auth/password/signup", withInvitation(json("POST", { id, password }), invite)),
  /** 画面ごと移る先。招待は、もどってくるまでサーバーが覚えておく */
  checkInvitation: (token: string, signal?: AbortSignal) => request<JoinResponse>("/api/join", withInvitation({ signal }, token)),
  /** Google へ移る前に、招待をサーバーの Cookie に預ける */
  holdInvitation: (token: string) => request<{ ok: true }>("/api/auth/google/invitation", withInvitation({ method: "POST" }, token)),
  googleUrl: (invite?: string) => `/api/auth/google${inviteQuery(invite)}`,
  join: (token: string, signal?: AbortSignal) => request<JoinResponse>(`/api/join/${encodeURIComponent(token)}`, { signal }),
  setPassword: (input: { id?: string; current?: string; password: string }) => request<{ ok: true }>("/api/auth/password", json("PUT", input)),
  logout: () => request<{ ok: true }>("/api/auth/logout", { method: "POST" }),
};

/** 開発サーバーの、テスト用のログイン。使う所がビルドから落ちるので、これも落ちる */
export const testLogin = (user: number) => request<{ ok: true }>("/api/auth/test", json("POST", { user }));

/** 一覧やタイルには small を頼む（小さな版が無い写真は、元の写真が返る） */
export type PhotoSize = "small";
/** 写真の URL を作る関数。画面の部品はこの形で受け取る */
export type PhotoUrl = (id: string, size?: PhotoSize) => string;
const sizeQuery = (size?: PhotoSize) => (size ? `?size=${size}` : "");

export const ownerApi = {
  me: () => request<Me>(`${O}/me`),
  rename: (name: string) => request<Me>(`${O}/me`, json("PATCH", { name })),
  deleteMe: () => request<{ ok: true }>(`${O}/me`, { method: "DELETE" }),
  places: (signal?: AbortSignal) => request<OwnerPlacesResponse>(`${O}/places`, { signal }).then((r) => r.places),
  createPlace: (input: NewPlace) => request<OwnerPlace>(`${O}/places`, json("POST", input)),
  /** 友達リンク・リストのリンク・保存したリストの先の場所を「行きたい」に足す。中身はサーバーが写す */
  copyPlace: (from: CopySource, placeId: string) => request<CopyResponse>(`${O}/places/copies`, json("POST", { ...from, placeId })),
  /** 保存したリスト。トークンは URL に入れず、本文で送る */
  saved: () => request<SavedListsResponse>(`${O}/saved`).then((r) => r.lists),
  saveList: (token: string) => request<{ listId: string }>(`${O}/saved`, json("POST", { token })),
  savedList: (listId: string, signal?: AbortSignal) => request<SavedListResponse>(`${O}/saved/${encodeURIComponent(listId)}`, { signal }),
  savedPhotoUrl: (listId: string, id: string, size?: PhotoSize) => `${O}/saved/${encodeURIComponent(listId)}/photos/${id}${sizeQuery(size)}`,
  writeMemo: (listId: string, placeId: string | null, memo: string) =>
    request<{ ok: true }>(`${O}/saved/${encodeURIComponent(listId)}${placeId === null ? "" : `/places/${encodeURIComponent(placeId)}`}/memo`, json("PUT", { memo })),
  removeSaved: (listId: string) => request<{ ok: true }>(`${O}/saved/${encodeURIComponent(listId)}`, { method: "DELETE" }),
  patchPlace: (id: string, patch: PlacePatch) => request<OwnerPlace>(`${O}/places/${id}`, json("PATCH", patch)),
  deletePlace: (id: string) => request<{ ok: true }>(`${O}/places/${id}`, { method: "DELETE" }),
  deletePhoto: (id: string) => request<{ ok: true }>(`${O}/photos/${id}`, { method: "DELETE" }),
  lists: () => request<ListsResponse>(`${O}/lists`).then((r) => r.lists),
  createList: (input: { name: string; placeIds: string[] }) => request<PlaceList>(`${O}/lists`, json("POST", input)),
  patchList: (id: string, patch: { name?: string; placeIds?: string[] }) => request<PlaceList>(`${O}/lists/${id}`, json("PATCH", patch)),
  deleteList: (id: string) => request<{ ok: true }>(`${O}/lists/${id}`, { method: "DELETE" }),
  setPlaceLists: (placeId: string, listIds: string[]) => request<ListsResponse>(`${O}/places/${placeId}/lists`, json("PUT", { listIds })).then((r) => r.lists),
  search: (q: string) => request<SearchResponse>(`${O}/search?q=${encodeURIComponent(q)}`).then((r) => r.candidates),
  locate: (lat: number, lon: number) => request<LocateResponse>(`${O}/locate?lat=${lat}&lon=${lon}`, { signal: AbortSignal.timeout(6000) }).then((r) => r.address),
  listLinks: () => request<ListLinksResponse>(`${O}/list-links`).then((r) => r.links),
  shareList: (listId: string) => request<ListLink>(`${O}/lists/${listId}/link`, { method: "PUT" }),
  unshareList: (listId: string) => request<{ ok: true }>(`${O}/lists/${listId}/link`, { method: "DELETE" }),
  friends: () => request<FriendsResponse>(`${O}/friends`).then((r) => r.friends),
  createFriend: (name: string) => request<FriendLink>(`${O}/friends`, json("POST", { name })),
  friendAction: (id: string, action: "revoke" | "reissue") => request<FriendLink>(`${O}/friends/${id}`, json("PATCH", { action })),
  received: () => request<ReceivedBooksResponse>(`${O}/received`).then((r) => r.books),
  receive: (token: string) => request<{ ok: true }>(`${O}/received`, json("POST", { token })),
  receivedLink: (id: string) => request<ReceivedLinkResponse>(`${O}/received/${id}/link`),
  removeReceived: (id: string) => request<{ ok: true }>(`${O}/received/${id}`, { method: "DELETE" }),
  receivedPhotoUrl: (id: string, photoId: string) => `${O}/received/${id}/photos/${photoId}?size=small`,
  aiEntries: (signal?: AbortSignal) => request<AiEntriesResponse>(`${O}/ai-entries`, { signal }),
  confirmPlace: (id: string) => request<{ ok: true }>(`${O}/places/${id}/confirm`, { method: "POST" }),
  confirmBatch: (batch: string) => request<{ ok: true }>(`${O}/ai-batches/${batch}/confirm`, { method: "POST" }),
  undoBatch: (batch: string) => request<{ removed: number }>(`${O}/ai-batches/${batch}`, { method: "DELETE" }),
  answerProposal: (listId: string, placeId: string, accept: boolean) => request<{ ok: true }>(`${O}/lists/${listId}/proposals/${placeId}`, { method: accept ? "PUT" : "DELETE" }),
  photoUsage: () => request<PhotoUsageResponse>(`${O}/photo-usage`),
  keys: () => request<ApiKeysResponse>(`${O}/keys`).then((r) => r.keys),
  createKey: (name: string) => request<NewApiKey>(`${O}/keys`, json("POST", { name })),
  setKeyEdit: (id: ApiKey["id"], canEdit: boolean) => request<{ ok: true }>(`${O}/keys/${id}`, json("PATCH", { canEdit })),
  stopKey: (id: string) => request<{ ok: true }>(`${O}/keys/${id}`, { method: "DELETE" }),
  invitations: () => request<InvitationsResponse>(`${O}/invitations`).then((r) => r.invitations),
  createInvitation: (name: string) => request<NewInvitation>(`${O}/invitations`, json("POST", { name })),
  cancelInvitation: (id: string) => request<{ ok: true }>(`${O}/invitations/${id}`, { method: "DELETE" }),
  questions: () => request<QuestionsResponse>(`${O}/questions`).then((r) => r.questions),
  createQuestion: (body: string) => request<Question>(`${O}/questions`, json("POST", { body })),
  closeQuestion: (id: string) => request<Question>(`${O}/questions/${id}`, json("PATCH", { action: "close" })),
  photoUrl: (id: string, size?: PhotoSize) => `${O}/photos/${id}${sizeQuery(size)}`,
  uploadSmallPhoto: (id: string, blob: Blob) => request<{ ok: true }>(`${O}/photos/${id}/small`, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: blob }),
};

export const previewApi = {
  book: (signal?: AbortSignal) => request<BookResponse>("/api/book", { signal }),
  photoUrl: (id: string, size?: PhotoSize) => `/api/photos/${id}${sizeQuery(size)}`,
};

/** 見せてもらう側のリンクの種類。"b" は友達リンク（帳面全体）、"l" はリスト1つのリンク */
export type LinkKind = "b" | "l";
export type CopySource = { token: string } | { listToken: string } | { savedListId: string };
export const friendApi = (token: string, kind: LinkKind = "b") => {
  const base = `/api/${kind}/${encodeURIComponent(token)}`;
  return {
    book: (signal?: AbortSignal) => request<BookResponse>(`${base}/book`, { signal }),
    copies: (signal?: AbortSignal) => request<CopiesResponse>(`${base}/copies`, { signal }),
    /** リストのリンクだけ。開いている人自身の状態 */
    viewer: (signal?: AbortSignal) => request<ViewerResponse>(`${base}/viewer`, { signal }),
    photoUrl: (id: string, size?: PhotoSize) => `${base}/photos/${id}${sizeQuery(size)}`,
  };
};

export const questionApi = (token: string) => {
  const base = `/api/q/${encodeURIComponent(token)}`;
  return {
    get: (signal?: AbortSignal) => request<PublicQuestion>(base, { signal }),
    search: (q: string) => request<{ candidates: PlaceCandidate[] }>(`${base}/search?q=${encodeURIComponent(q)}`).then((r) => r.candidates),
    answer: (answer: Answer) => request<{ ok: true }>(`${base}/answers`, json("POST", answer)),
  };
};

/** 進み具合が取れるので写真だけ XHR。本文は JPEG そのもの */
export function uploadPhoto(placeId: string, blob: Blob, onProgress: (ratio: number) => void): Promise<{ id: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${O}/places/${placeId}/photos`);
    xhr.setRequestHeader("Content-Type", "image/jpeg");
    if (currentLang() === "en") xhr.setRequestHeader(LANG_HEADER, "en");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = xhr.ontimeout = () => reject(new ApiFailure("", 0, "network"));
    xhr.onload = () => {
      let code = "";
      try {
        const body = JSON.parse(xhr.responseText) as { id?: string; error?: string };
        if (xhr.status >= 200 && xhr.status < 300 && body.id) return resolve({ id: body.id });
        code = body.error ?? "";
      } catch {
        // JSON でない応答
      }
      if (xhr.status === 401) return reject(loginFailure());
      if (xhr.status === 403 && code === "owner_only") return reject(new ApiFailure("", 403, "owner_only"));
      reject(new ApiFailure(readable(code) ? code : "", xhr.status, "other"));
    };
    xhr.timeout = 120_000;
    xhr.send(blob);
  });
}
