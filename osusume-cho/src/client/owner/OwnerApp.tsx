import { type ComponentType, type ReactNode, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import type { AiListEntry, FriendLink, OwnerPlace } from "../../shared/types";
import { t } from "../i18n";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Book, BookSkeleton } from "../book/Book";
import { messageOf, ownerApi } from "../lib/api";
import { aiEntriesOptions } from "../lib/queries";
import { toast } from "../ui/feedback";
import { AiWaiting } from "./AiWaiting";
import { store } from "../lib/device";
import { later, whenIdle } from "../lib/later";
import { SendFilter } from "../book/SendFilter.later";
import { closeParams, openParams, setParams, useParams } from "../lib/nav";
import { upgradeOldTab } from "../lib/oldUrls";
import { IconUser } from "../ui/icons";
import { ErrorState } from "../ui/parts";
import { Sheet } from "../ui/Sheet";
import { type Tab, TabBar } from "../ui/TabBar";
import type { FlowMode } from "./PlaceFlow";
import { SessionGate, useSession } from "./session";
import type { TourProps } from "./Tour";
import { OwnerProvider, useFriends, useLists, useOwnerActions, usePlaces } from "./store";

const NO_FRIENDS: FriendLink[] = [];
const NO_WAITING: AiListEntry[] = [];
// 最初の地図と一覧に要らない画面は、あとで読む。手が空いたら全部読んでおく（最初の操作を待たせない）
const Friends = later(() => import("./Friends").then((m) => m.Friends));
const ListEditor = later(() => import("./ListEditor").then((m) => m.ListEditor));
const PickLists = later(() => import("./PickLists").then((m) => m.PickLists));
const PlaceFlow = later(() => import("./PlaceFlow").then((m) => m.PlaceFlow));
const Settings = later(() => import("./Settings").then((m) => m.Settings));
const SavedList = later(() => import("./SavedList").then((m) => m.SavedList));
const ShareList = later(() => import("./ShareList").then((m) => m.ShareList));
const AiReview = later(() => import("./AiReview").then((m) => m.default));
const ON_DEMAND = [Friends, ListEditor, PickLists, PlaceFlow, Settings, SavedList, ShareList, AiReview, SendFilter];
// 案内は、出すときだけ読む。読めなければ出さないだけ
const Tour = later<TourProps>(() => import("./Tour").then((m) => m.default, (): ComponentType<TourProps> => () => null));
/** 見たかどうかは端末に残す（ログアウトしても消えない）。別の端末では、もう一度だけ出る */
const tourKey = (userId: string) => `osusume:tour:${userId}`;

export function OwnerApp() {
  return (
    <SessionGate>
      <OwnerProvider>
        <Shell />
      </OwnerProvider>
    </SessionGate>
  );
}

function Shell() {
  const params = useParams();
  const tab: Tab = params.get("tab") === "friends" ? "friends" : "home";
  const flowParam = params.get("f");
  const listParam = params.get("l");
  const editorParam = params.get("le");
  const settingsOpen = params.has("set");
  const { me } = useSession();
  const [touring, setTouring] = useState(() => !store.get(tourKey(me.id)));
  const shareParam = params.get("ls");
  const savedParam = params.get("sv");

  // 前にあったタブの URL
  useEffect(() => {
    const changes = upgradeOldTab(params);
    if (changes) setParams(changes);
  }, [params]);

  const placesQuery = usePlaces();
  const listsQuery = useLists();
  const places = placesQuery.data;
  const lists = listsQuery.data;
  const friends = useFriends().data ?? NO_FRIENDS;
  // 「友達」タブは、開くか手が空くまで作らない
  const [warm, setWarm] = useState(false);
  useEffect(() => whenIdle(() => {
    for (const part of ON_DEMAND) part.preload();
    setWarm(true);
  }, 1500), []);

  const goTab = useCallback((to: Tab) => setParams({ tab: to === "home" ? null : to, p: null, sv: null }), []);
  // 地図に居るときにもう一度押すと、開いているリストを閉じる
  const goHome = () => (tab === "home" && listParam ? closeParams({ l: null, sel: null }) : goTab("home"));
  const editList = useCallback((id: string) => openParams({ le: id }), []);
  const edit = useCallback((p: OwnerPlace) => openParams({ f: `e:${p.id}` }), []);
  const went = useCallback((p: OwnerPlace) => openParams({ f: `w:${p.id}` }), []);
  const add = useCallback(() => openParams({ f: "new" }), []);

  const addToList = useCallback((p: OwnerPlace) => openParams({ la: p.id }), []);
  const pickListsFor = params.get("la");
  const shareList = useCallback((id: string) => openParams({ ls: id }), []);
  const goFriends = useCallback(() => goTab("friends"), [goTab]);
  const client = useQueryClient();
  const { upsertPlace } = useOwnerActions();
  const waiting = useQuery(aiEntriesOptions(me.id)).data?.waiting ?? NO_WAITING;
  const ai = useMemo(
    () => ({
      waiting,
      review: () => openParams({ ar: "1" }),
      confirm: (p: OwnerPlace) => {
        ownerApi
          .confirmPlace(p.id)
          .then(async () => {
            await upsertPlace({ ...p, ai: undefined });
            toast(t.ai.confirmed);
          })
          .catch((error: unknown) => toast(messageOf(error), "error"));
        void client.invalidateQueries({ queryKey: aiEntriesOptions(me.id).queryKey });
      },
      banner: (listId: string) => <AiWaiting listId={listId} />,
    }),
    [waiting, upsertPlace, client, me.id],
  );
  const ownerProps = useMemo(() => ({ ai, friends, onEdit: edit, onWent: went, onAddToList: addToList, onAdd: add, onEditList: editList, onShareList: shareList, onGoFriends: goFriends }), [ai, friends, edit, went, addToList, add, editList, shareList, goFriends]);
  const avatar = useMemo(() => <AvatarButton />, []);
  const mode: FlowMode | null = useMemo(() => {
    if (flowParam === "new" && editorParam !== null) return { kind: "new", listId: null, pick: true };
    if (flowParam === "new") return { kind: "new", listId: tab === "home" && lists?.some((l) => l.id === listParam) ? listParam : null };
    const m = /^([ew]):(.+)$/.exec(flowParam ?? "");
    const place = m && places?.find((p) => p.id === m[2]);
    return m && place ? { kind: m[1] === "e" ? "edit" : "went", place } : null;
  }, [flowParam, places, lists, listParam, tab, editorParam]);
  const editing = lists?.find((l) => l.id === editorParam);
  // 案内は、地図の画面に何も重なっていないときだけ
  const plainHome = tab === "home" && places !== undefined && lists !== undefined && !["f", "set", "l", "le", "lp", "p", "ls", "la", "sv", "ar"].some((key) => params.has(key));

  const loadError = (places === undefined && placesQuery.error) || (lists === undefined && listsQuery.error);

  let content: ReactNode;
  if (places === undefined || lists === undefined) {
    content = loadError ? (
      <div className="page-scroll">
        <ErrorState
          error={loadError}
          onRetry={() => {
            void placesQuery.refetch();
            void listsQuery.refetch();
          }}
        />
      </div>
    ) : (
      <BookSkeleton />
    );
  } else {
    content = (
      <>
        <Panel active={tab === "home"}>
          <Book places={places} lists={lists} photoUrl={ownerApi.photoUrl} active={tab === "home"} owner={ownerProps} trailing={avatar} />
        </Panel>
        <Panel active={tab === "friends"}>
          <div inert={!!savedParam}>
            {(warm || tab === "friends") && (
              <Suspense fallback={null}>
                <Friends onGoWant={() => setParams({ tab: null, sub: null, p: null, l: null, st: "want" })} />
              </Suspense>
            )}
          </div>
          {savedParam && tab === "friends" && (
            <div className="panel panel-open saved-panel">
              <Suspense fallback={null}>
                <SavedList key={savedParam} listId={savedParam} />
              </Suspense>
            </div>
          )}
        </Panel>
      </>
    );
  }

  return (
    <div className="app">
      <main className="panels">{content}</main>
      <TabBar active={tab} onHome={goHome} onAdd={add} onFriends={() => goTab("friends")} />
      {/* 重ねる画面は、1つずつ待つ（1つが読み込み中でも、開いているほかの画面を隠さない） */}
      {settingsOpen && (
        <Suspense fallback={null}>
          <Sheet variant="full" label={t.settings.title} onClose={() => closeParams({ set: null })} className="settings-sheet">
            <Settings onTour={() => setTouring(true)} />
          </Sheet>
        </Suspense>
      )}
      <Suspense fallback={null}>{lists && places && (editorParam === "new" ? <ListEditor list={null} /> : editing && <ListEditor key={editing.id} list={editing} />)}</Suspense>
      <Suspense fallback={null}>{shareParam && <ShareList id={shareParam} />}</Suspense>
      <Suspense fallback={null}>{mode && <PlaceFlow key={flowParam} mode={mode} />}</Suspense>
      <Suspense fallback={null}>{pickListsFor && <PickLists placeId={pickListsFor} />}</Suspense>
      <Suspense fallback={null}>{params.has("ar") && <AiReview />}</Suspense>
      {flowParam && flowParam !== "new" && !mode && places && <FlowMissing />}
      {touring && plainHome && (
        <Suspense fallback={null}>
          <Tour onShown={() => store.set(tourKey(me.id), 1)} onClose={() => setTouring(false)} />
        </Suspense>
      )}
    </div>
  );
}

/** 地図の右上の丸。押すと設定 */
function AvatarButton() {
  const { me } = useSession();
  const [broken, setBroken] = useState(false);
  const initial = [...me.name][0];
  return (
    <button type="button" className="avatar-btn" aria-label={t.settings.title} onClick={() => openParams({ set: "1" })}>
      {me.picture && !broken ? (
        <img src={me.picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      ) : (
        <span aria-hidden="true">{initial ?? <IconUser />}</span>
      )}
    </button>
  );
}

/** 開いていた場所が消えている URL。フォームは出さず、URL だけ戻す */
function FlowMissing() {
  // 削除のときはフォーム自身が閉じる（0.2秒）。それを待ち、残っていたら閉じる
  useEffect(() => {
    const id = window.setTimeout(() => closeParams({ f: null }), 500);
    return () => clearTimeout(id);
  }, []);
  return null;
}

function Panel({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <section className="panel" data-active={active} inert={!active} aria-hidden={!active}>
      {children}
    </section>
  );
}

