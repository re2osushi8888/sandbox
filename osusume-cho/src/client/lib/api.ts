import type {
  Answer,
  AuthOptions,
  BookResponse,
  CopiesResponse,
  CopyResponse,
  FriendLink,
  FriendsResponse,
  ListsResponse,
  LocateResponse,
  Me,
  NewPlace,
  OwnerPlace,
  OwnerPlacesResponse,
  PlaceCandidate,
  PlaceList,
  PlacePatch,
  PublicQuestion,
  Question,
  QuestionsResponse,
  SearchResponse,
} from "../../shared/types";

export const OWNER_ONLY_MESSAGE = "Macに表示された鍵付きのURLを開いてください";
const GENERIC = "うまくいきませんでした。もう一度試してください";
const OFFLINE = "通信できませんでした。電波のよいところでもう一度試してください";

export type FailureKind = "network" | "not_found" | "owner_only" | "login" | "other";

export class ApiFailure extends Error {
  constructor(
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
  return new ApiFailure("ログインしてください", 401, "login");
}

const hasJapanese = (s: string) => /[぀-ヿ㐀-鿿]/.test(s);

async function failureOf(res: Response): Promise<ApiFailure> {
  let code = "";
  try {
    code = ((await res.json()) as { error?: string }).error ?? "";
  } catch {
    // 本文が JSON でなければ code は空のまま
  }
  if (res.status === 401) return loginFailure();
  if (res.status === 403 && code === "owner_only") return new ApiFailure(OWNER_ONLY_MESSAGE, 403, "owner_only");
  if (res.status === 404 && code === "not_found") return new ApiFailure("見つかりませんでした", 404, "not_found");
  return new ApiFailure(hasJapanese(code) ? code : GENERIC, res.status, "other");
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiFailure(OFFLINE, 0, "network");
  }
  if (!res.ok) throw await failureOf(res);
  return (await res.json()) as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const messageOf = (error: unknown): string => (error instanceof ApiFailure ? error.message : GENERIC);

const O = "/api/owner";

export const authApi = {
  options: () => request<AuthOptions>("/api/auth"),
  login: (id: string, password: string) => request<{ ok: true }>("/api/auth/password/login", json("POST", { id, password })),
  signup: (id: string, password: string) => request<{ ok: true }>("/api/auth/password/signup", json("POST", { id, password })),
  setPassword: (input: { id?: string; current?: string; password: string }) => request<{ ok: true }>("/api/auth/password", json("PUT", input)),
  logout: () => request<{ ok: true }>("/api/auth/logout", { method: "POST" }),
};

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
  /** 友達リンクの先の場所を「行きたい」に足す。中身はサーバーが写す */
  copyPlace: (token: string, placeId: string) => request<CopyResponse>(`${O}/places/copies`, json("POST", { token, placeId })),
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
  friends: () => request<FriendsResponse>(`${O}/friends`).then((r) => r.friends),
  createFriend: (name: string) => request<FriendLink>(`${O}/friends`, json("POST", { name })),
  friendAction: (id: string, action: "revoke" | "reissue") => request<FriendLink>(`${O}/friends/${id}`, json("PATCH", { action })),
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

export const friendApi = (token: string) => ({
  book: (signal?: AbortSignal) => request<BookResponse>(`/api/b/${encodeURIComponent(token)}/book`, { signal }),
  copies: (signal?: AbortSignal) => request<CopiesResponse>(`/api/b/${encodeURIComponent(token)}/copies`, { signal }),
  photoUrl: (id: string, size?: PhotoSize) => `/api/b/${encodeURIComponent(token)}/photos/${id}${sizeQuery(size)}`,
});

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
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = xhr.ontimeout = () => reject(new ApiFailure(OFFLINE, 0, "network"));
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
      if (xhr.status === 403 && code === "owner_only") return reject(new ApiFailure(OWNER_ONLY_MESSAGE, 403, "owner_only"));
      reject(new ApiFailure(hasJapanese(code) ? code : GENERIC, xhr.status, "other"));
    };
    xhr.timeout = 120_000;
    xhr.send(blob);
  });
}
