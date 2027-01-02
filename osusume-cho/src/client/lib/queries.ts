import { queryOptions, type QueryClient, type QueryFunctionContext, type QueryKey } from "@tanstack/react-query";
import type { ListLink, Me, OwnerPlace } from "../../shared/types";
import { clearDrafts } from "../owner/drafts";
import { authApi, friendApi, type LinkKind, ownerApi, previewApi, questionApi } from "./api";
import { store } from "./device";
import { takeFirstBook } from "./first";
import { cacheEpoch, dropPreviousUser, isRefusal, USER_KEY } from "./persist";
import { persister } from "./queryClient";

// 取得の鍵と queryOptions はここだけ。持ち主のものは userId を鍵に含め、別の人の内容を読めないようにする。
// 端末に残す範囲は persist.ts が決める（鍵の形を変えたら、そちらの許可も合わせる）

export const ownerKeys = {
  me: ["owner", "me"] as const,
  places: (uid: string) => ["owner", uid, "places"] as const,
  lists: (uid: string) => ["owner", uid, "lists"] as const,
  friends: (uid: string) => ["owner", uid, "friends"] as const,
  listLinks: (uid: string) => ["owner", uid, "listLinks"] as const,
  questions: (uid: string) => ["owner", uid, "questions"] as const,
  invitations: (uid: string) => ["owner", uid, "invitations"] as const,
  received: (uid: string) => ["owner", uid, "received"] as const,
  saved: (uid: string) => ["owner", uid, "saved"] as const,
  keys: (uid: string) => ["owner", uid, "keys"] as const,
  photoUsage: (uid: string) => ["owner", uid, "photoUsage"] as const,
  aiEntries: (uid: string) => ["owner", uid, "aiEntries"] as const,
};

/** この端末を別の人が使い始めたら、前の人の下書きを見せない */
function rememberUser(id: string) {
  const last = store.get<string>(USER_KEY);
  if (last !== null && last !== id) clearDrafts();
  store.set(USER_KEY, id);
}

async function fetchMe(client: QueryClient): Promise<Me> {
  const known = client.getQueryData<Me>(ownerKeys.me);
  const epoch = cacheEpoch();
  // まだ自分の id が分からない（初回・ログイン直後）ときは、me を待たずに場所とリストも取りに行く。
  // 失敗はここでは見ない。画面側の取得がやり直す
  const early = known ? null : Promise.allSettled([ownerApi.places(), ownerApi.lists()]);
  const me = await ownerApi.me();
  // 待っている間に消されていたら、この返事は捨てられる。「最後にログインした人」や下書きに触らない
  if (epoch !== cacheEpoch()) return me;
  const dropped = dropPreviousUser(client, persister, known?.id, me.id);
  rememberUser(me.id);
  if (early) {
    const [places, lists] = await early;
    // 待っている間にログアウトなどで消されていたら、書かない
    if (epoch + (dropped ? 1 : 0) === cacheEpoch()) {
      if (places.status === "fulfilled" && client.getQueryData(ownerKeys.places(me.id)) === undefined) client.setQueryData(ownerKeys.places(me.id), places.value);
      if (lists.status === "fulfilled" && client.getQueryData(ownerKeys.lists(me.id)) === undefined) client.setQueryData(ownerKeys.lists(me.id), lists.value);
    }
  }
  return me;
}

/**
 * サーバーが「見せない」と答えたら、前に取れた内容を捨てる。残しておくと、次に通信が切れたときの失敗で
 * 「見せない」の答えが上書きされ、内容がまた出て、端末にも書き戻る
 */
const refusable =
  <T>(load: (context: QueryFunctionContext) => Promise<T>) =>
  async (context: QueryFunctionContext): Promise<T> => {
    try {
      return await load(context);
    } catch (error) {
      if (isRefusal(error)) context.client.getQueryCache().find({ queryKey: context.queryKey, exact: true })?.setState({ data: undefined, status: "pending" });
      throw error;
    }
  };

/** 持ち主でないと言われたら、me のほかの持ち主の内容も捨てる */
async function fetchMeOrForget(client: QueryClient): Promise<Me> {
  try {
    return await fetchMe(client);
  } catch (error) {
    if (isRefusal(error)) client.removeQueries({ predicate: (q) => q.queryKey[0] === "owner" && q.queryKey.length > 2 });
    throw error;
  }
}

/** 名前やパスワードを変えた返事を書く。返事の前にログアウトや別の人のログインがあれば、書かない */
export function setOwnMe(client: QueryClient, next: Me) {
  client.setQueryData<Me>(ownerKeys.me, (current) => (current?.id === next.id ? next : current));
}

/** ログイン方法。端末には残さない */
export const authOptions = queryOptions({ queryKey: ["auth"], queryFn: () => authApi.options(), gcTime: 0 });

export const meOptions = queryOptions({ queryKey: ownerKeys.me, queryFn: refusable(({ client }) => fetchMeOrForget(client)) });
// staleTime: 最初に開くとき fetchMe が先に取った内容を、画面が出た直後にもう一度取らない
const JUST_FETCHED = 2_000;
export const placesOptions = (uid: string) => queryOptions({ queryKey: ownerKeys.places(uid), queryFn: refusable(() => ownerApi.places()), staleTime: JUST_FETCHED });
export const listsOptions = (uid: string) => queryOptions({ queryKey: ownerKeys.lists(uid), queryFn: refusable(() => ownerApi.lists()), staleTime: JUST_FETCHED });
export const friendsOptions = (uid: string) => queryOptions({ queryKey: ownerKeys.friends(uid), queryFn: refusable(() => ownerApi.friends()) });
// リストのリンクの一覧はトークンを含むので、端末には残さない
export const listLinksOptions = (uid: string) => queryOptions({ queryKey: ownerKeys.listLinks(uid), queryFn: refusable(() => ownerApi.listLinks()) });
/** リストのリンクを出す（もうあれば同じもの）。round は、止めたあとに作り直すときに進める */
export const listShareOptions = (uid: string, listId: string, round: number) =>
  queryOptions({
    queryKey: ["owner", uid, "listShare", listId, round],
    queryFn: async ({ client }) => {
      const link = await ownerApi.shareList(listId);
      await patchData<ListLink[]>(client, ownerKeys.listLinks(uid), (all) => [link, ...all.filter((l) => l.listId !== listId)]);
      return link;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
export const questionsOptions = (uid: string) => queryOptions({ queryKey: ownerKeys.questions(uid), queryFn: refusable(() => ownerApi.questions()) });
export const receivedOptions = (uid: string) => queryOptions({ queryKey: ownerKeys.received(uid), queryFn: refusable(() => ownerApi.received()) });
// 保存したリストは端末に残さない（送った人が止めたら、すぐ消えるように）。持ち主の鍵なので、ログアウトで消える
export const savedListsOptions = (uid: string) => queryOptions({ queryKey: ownerKeys.saved(uid), queryFn: refusable(() => ownerApi.saved()) });
export const savedListOptions = (uid: string, listId: string) =>
  queryOptions({ queryKey: ["owner", uid, "savedList", listId], queryFn: refusable(({ signal }) => ownerApi.savedList(listId, signal)), gcTime: 0, refetchOnMount: "always", refetchOnWindowFocus: "always" });
/** リストのリンクを開いている人自身の状態。端末には残さない */
export const viewerOptions = (token: string) => queryOptions({ queryKey: ["viewer", linkId(token)], queryFn: ({ signal }) => friendApi(token, "l").viewer(signal), gcTime: 0, refetchOnWindowFocus: "always" });
/** この端末で作った、リストに付ける招待。メモリにだけ持つ */
export const madeInviteKey = (uid: string, listId: string) => ["owner", uid, "listInvite", listId] as const;
/** 付いてきた招待がまだ使えるか */
export const heldInviteOptions = (token: string) => queryOptions({ queryKey: ["join", linkId(token)], queryFn: ({ signal }) => authApi.checkInvitation(token, signal), gcTime: 0, retry: false });
/** 友達の帳面を開いたことを、ログインしている自分に覚えさせる（1回開くごとに1回）。端末には残さない */
export const receiveOptions = (token: string) =>
  queryOptions({
    queryKey: ["receive", linkId(token)],
    queryFn: async ({ client }) => {
      await ownerApi.receive(token);
      void client.invalidateQueries({ predicate: (q) => q.queryKey[0] === "owner" && q.queryKey[2] === "received" });
      return true;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
// AI がリストに入れたもの。端末には残さない
export const aiEntriesOptions = (uid: string) => queryOptions({ queryKey: ownerKeys.aiEntries(uid), queryFn: refusable(({ signal }) => ownerApi.aiEntries(signal)), staleTime: JUST_FETCHED });
// AI のキー。端末には残さない
export const photoUsageOptions = (uid: string) => queryOptions({ queryKey: ownerKeys.photoUsage(uid), queryFn: refusable(() => ownerApi.photoUsage()), refetchOnMount: "always" });
export const keysOptions = (uid: string) => queryOptions({ queryKey: ownerKeys.keys(uid), queryFn: refusable(() => ownerApi.keys()), refetchOnMount: "always" });
// 招待の画面を開いたときだけ取る
export const invitationsOptions = (uid: string) => queryOptions({ queryKey: ownerKeys.invitations(uid), queryFn: refusable(() => ownerApi.invitations()) });
/** 招待を開いた人に見せるもの。端末には残さない */
export const joinOptions = (token: string) => queryOptions({ queryKey: ["join", token], queryFn: refusable(({ signal }) => authApi.join(token, signal)), gcTime: 0 });

/** 端末に残す鍵にトークンそのものを書かないためのハッシュ（cyrb53。http の LAN では crypto.subtle が使えない） */
export function linkId(token: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < token.length; i++) {
    const c = token.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

// HTML に入ってきた内容は、取ったばかり。開いた直後にもう一度は取らない
const FIRST_FRESH = 10_000;
const openedAt = () => performance.timeOrigin;
// 端末から戻した内容には当てはめない。止めたリンクの内容が、読み込み直したときに残って見えないようにする
const freshIfFirst = (query: { state: { dataUpdatedAt: number } }) => (query.state.dataUpdatedAt === openedAt() ? FIRST_FRESH : 0);
// 友達の帳面は、リンクごとに端末に残す。質問と「友達からの見え方」は残さず、使い終わったらメモリからも捨てる
// 鍵はトークンのハッシュ。トークンそのものは鍵（端末）に書かない
export const friendBookOptions = (token: string) => queryOptions({ queryKey: ["friend", linkId(token)], queryFn: refusable(({ signal }) => friendApi(token).book(signal)), initialData: () => takeFirstBook("b", token), initialDataUpdatedAt: openedAt, staleTime: freshIfFirst });
// リスト1つのリンクの内容は残さない。止めたあとに、前の内容が出ないように
export const listBookOptions = (token: string) => queryOptions({ queryKey: ["sharedList", linkId(token)], queryFn: refusable(({ signal }) => friendApi(token, "l").book(signal)), gcTime: 0, initialData: () => takeFirstBook("l", token), initialDataUpdatedAt: openedAt, staleTime: freshIfFirst });
/** 見ている人が、この帳面の場所を足せるか。端末には残さない */
export const copiesOptions = (token: string, kind: LinkKind = "b") => queryOptions({ queryKey: ["copies", linkId(token), kind], queryFn: ({ signal }) => friendApi(token, kind).copies(signal), gcTime: 0 });
export const previewOptions = queryOptions({ queryKey: ["preview"], queryFn: refusable(({ signal }) => previewApi.book(signal)), gcTime: 0 });
export const publicQuestionOptions = (token: string) => queryOptions({ queryKey: ["question", token], queryFn: refusable(({ signal }) => questionApi(token).get(signal)), gcTime: 0 });


/**
 * 保存・削除の結果を、取り直さずに反映する。取得の最中なら、その結果は変更より前の状態かもしれないので、
 * 捨てて（cancelQueries）変更を書き、あとで取り直す。まだ何も無いときは、変更を書けないので取り直すだけ。
 * 最初の取得が動いていると invalidateQueries は取り直さないので、先に止める
 */
export async function patchData<T>(client: QueryClient, key: QueryKey, change: (data: T) => T): Promise<void> {
  const refetch = () => void client.invalidateQueries({ queryKey: key, exact: true });
  if (client.getQueryData(key) === undefined) {
    await client.cancelQueries({ queryKey: key, exact: true });
    return refetch();
  }
  const fetching = client.isFetching({ queryKey: key, exact: true }) > 0;
  await client.cancelQueries({ queryKey: key, exact: true });
  client.setQueryData<T>(key, (data) => (data === undefined ? data : change(data)));
  if (fetching) refetch();
}

export const upsertIn = (places: OwnerPlace[], place: OwnerPlace): OwnerPlace[] => (places.some((p) => p.id === place.id) ? places.map((p) => (p.id === place.id ? place : p)) : [place, ...places]);
