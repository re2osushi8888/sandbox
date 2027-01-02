export type TagKind = "genre" | "scene";
export interface Tags {
  genre: string[];
  scene: string[];
}

/** 友達に見せてよい場所。ここにない項目（状態、公開範囲、市区町村より細かい住所、理由、教えてくれた人など）は意図的に返さない */
export interface FriendPlace {
  id: string;
  name: string;
  note: string;
  lat: number | null;
  lon: number | null;
  /** 「渋谷」「箱根」のような、人が口で言う呼び名 */
  area: string | null;
  /** 住所から読んだ都道府県と市区町村（「神奈川県」「横浜市」）。住所が無ければ null */
  pref: string | null;
  city: string | null;
  /** YYYY-MM */
  visitedMonth: string | null;
  tags: Tags;
  /** 表示順 */
  photoIds: string[];
  /** https の Google マップへのリンク。必ず入る */
  mapsUrl: string;
  /** まだ行っていない場所。付くのはリストのリンク（/l/:token）だけで、友達の帳面には「行きたい」自体が出ない */
  want?: true;
}

/** 「東京のお店」のようなリスト。placeIds の順に 1, 2, 3… と並ぶ。友達向けでは、友達に見える場所だけが入る */
export interface PlaceList {
  id: string;
  name: string;
  placeIds: string[];
}
export interface ListsResponse {
  lists: PlaceList[];
}

export interface BookResponse {
  /** 帳面の持ち主の名前。付けていなければ空 */
  ownerName: string;
  places: FriendPlace[];
  /** 友達に見える場所が1つも無いリストは、あることも知らせない */
  lists: PlaceList[];
}

/** 友達の帳面を見ている人が、場所を自分の「行きたい」に足せるか。ログインしていない人と、自分のリンクを開いた人は足せない */
export interface CopiesResponse {
  canCopy: boolean;
  /** もう足してある場所（FriendPlace の id）。ほかの友達の帳面のものも入る */
  copiedIds: string[];
}
export interface CopyResponse {
  /** 自分の帳面にできた「行きたい」 */
  place: OwnerPlace;
  /** 前に足してあれば false */
  added: boolean;
}

/** 行きたい場所は公開できない、を型でも表す */
export type Sharing =
  | { status: "want"; visibility: "private" }
  | { status: "went"; visibility: "private" | "friends" };

export type OwnerPlace = FriendPlace &
  Sharing & {
    address: string | null;
    /** 気になった理由、友達がくれた言葉。友達には返さない */
    reason: string;
    /** 教えてくれた人。友達には返さない */
    sourceName: string | null;
    createdAt: string;
    /** AI が登録して、まだ直しても確認もしていない。name はキーの名前、batch は1回の呼び出し */
    ai?: { name: string; batch: string };
  };

export interface OwnerPlacesResponse {
  places: OwnerPlace[];
}

/** 追加するときの入力。公開範囲は指定できず、必ず「自分だけ」で始まる */
export interface NewPlace {
  status: "want" | "went";
  name: string;
  lat: number | null;
  lon: number | null;
  area?: string | null;
  address?: string | null;
  googleUrl?: string | null;
  note?: string;
  reason?: string;
  sourceName?: string | null;
  visitedMonth?: string | null;
  tags?: Tags;
}

/** 修正の入力。書いた項目だけ変わる。want から went にすると公開範囲は「自分だけ」になる */
export type PlacePatch = Omit<Partial<NewPlace>, "tags"> & { visibility?: "private" | "friends"; tags?: Partial<Tags> };

/** 店の検索結果 */
export interface PlaceCandidate {
  name: string;
  lat: number;
  lon: number;
  area: string | null;
  address: string | null;
  googleUrl: string | null;
  /** リンクに座標が無く、店名と住所から探した位置。町の真ん中などのことがあるので、地図で確かめてもらう */
  approximate?: true;
}
/** ピンを置いた位置の住所。調べられなければ null */
export interface LocateResponse {
  address: string | null;
}
export interface SearchResponse {
  candidates: PlaceCandidate[];
}

/** 見せるリンク（1人に1本）。開く先は /b/:token */
export interface FriendLink {
  id: string;
  name: string;
  token: string;
  createdAt: string;
  revokedAt: string | null;
}
export interface FriendsResponse {
  friends: FriendLink[];
}

/** リスト1つのリンク（1つのリストに1本）。開く先は /l/:token。ログインしていなくても、そのリストだけが見える */
export interface ListLink {
  listId: string;
  token: string;
  createdAt: string;
}
export interface ListLinksResponse {
  links: ListLink[];
}

/** リストのリンクを開いた人自身の状態。userId はログインしていなければ null。own は自分のリスト（保存できない） */
export interface ViewerResponse {
  userId: string | null;
  own: boolean;
  saved: boolean;
}

/** 保存したリストの一覧の1件。live が null は、送った人が止めた（消した） */
export interface SavedListSummary {
  listId: string;
  /** 自分のメモの数 */
  memos: number;
  live: { name: string; ownerName: string; places: number; photoIds: string[] } | null;
}
export interface SavedListsResponse {
  lists: SavedListSummary[];
}
export interface PlaceMemo {
  placeId: string;
  /** メモを書いたときの場所の名前 */
  name: string;
  memo: string;
}
export interface SavedListResponse {
  /** いま見えるもの。止められていれば null（送った人のものは何も返さない） */
  book: BookResponse | null;
  /** リスト全体の自分のメモ */
  memo: string;
  placeMemos: PlaceMemo[];
  copiedIds: string[];
}

/** 受け取った帳面の1人分（「友達」タブ）。中身は、いま友達に見えているものだけ */
export interface ReceivedBook {
  /** 受け取ったリンクの id */
  id: string;
  /** リンクを作った人の名前。付けていなければ空 */
  name: string;
  /** 見える場所の数 */
  places: number;
  /** 最後に開いたあとに増えた数 */
  added: number;
  /** 一覧に出す写真（3枚まで） */
  photoIds: string[];
}
export interface ReceivedBooksResponse {
  books: ReceivedBook[];
}
export interface ReceivedLinkResponse {
  token: string;
}

/** 教えてリンク（質問ごとに1本）。開く先は /q/:token */
export interface Question {
  id: string;
  body: string;
  token: string;
  createdAt: string;
  expiresAt: string;
  closedAt: string | null;
  answerCount: number;
}
export interface QuestionsResponse {
  questions: Question[];
}

/** 答える友達に見せる質問 */
export interface PublicQuestion {
  body: string;
  /** 質問した人の名前。付けていなければ空 */
  ownerName: string;
}

/** 友達の回答。店が見つからなければ、場所なしで店名だけでも送れる */
export interface Answer {
  friendName: string;
  comment: string;
  name: string;
  place: PlaceCandidate | null;
}

/** ログインしている自分 */
export interface Me {
  id: string;
  /** 友達の画面に出る名前。空なら出さない */
  name: string;
  /** ID とパスワードのログイン。まだ決めていなければ null */
  loginId: string | null;
  email: string | null;
  picture: string | null;
  /** Google アカウントをつないであるか */
  linked: boolean;
}

/** 登録の招待（1本で1人）。持ち主だけが見る */
export interface Invitation {
  id: string;
  /** だれに送るかのメモ。空でもよい */
  name: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
}
export interface InvitationsResponse {
  invitations: Invitation[];
}
/** 作ったときの1回だけ、トークンが付く。開く先は /join/:token */
export interface NewInvitation extends Invitation {
  token: string;
}
/** /join/:token を開いた人に見せるもの。from は招待した人の名前（空のこともある） */
export type JoinResponse = { loggedIn: true } | { loggedIn: false; from: string };

/** いま開いているアドレスで使えるログイン方法。ID とパスワードはいつも使える */
export interface AuthOptions {
  google: boolean;
  /** 新しく登録できるか */
  signup: boolean;
  /** 登録すると、いま Mac にある帳面がその人のものになるか */
  claims: boolean;
  /** 開発サーバーで、テスト用のログインを使えるときだけ付く */
  testLogin?: boolean;
}

/** AI をつなぐキー。キーそのものは、作った直後の1回だけ返す */
export interface ApiKey {
  id: string;
  name: string;
  /** 登録ずみの場所を直してよいか */
  canEdit: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}
/** 写真をあと何枚足せるか */
export interface PhotoUsageResponse {
  left: number;
  /** 残りが少ないので知らせる */
  warn: boolean;
  /** 全員の分を合わせた容量がいっぱい */
  storageFull: boolean;
}

export interface ApiKeysResponse {
  keys: ApiKey[];
}
export interface NewApiKey extends ApiKey {
  token: string;
}

export interface AiListEntry {
  listId: string;
  placeId: string;
  /** キーの名前 */
  by: string;
}
/** AI がリストに入れたもの。waiting は友達に見えるので確認待ち、added は入れてまだ持ち主が直していないもの */
export interface AiEntriesResponse {
  waiting: AiListEntry[];
  added: AiListEntry[];
}
