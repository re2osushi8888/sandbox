import { type ReactNode, useCallback, useEffect, useMemo } from "react";
import type { FriendLink, OwnerPlace } from "../../shared/types";
import { BookSkeleton } from "../book/Book";
import { Home } from "../book/Home";
import { ownerApi } from "../lib/api";
import { selectWant, selectWent } from "../lib/queries";
import { closeParams, openParams, setParams, useParams } from "../lib/nav";
import { IconHeart, IconGear, IconHome, IconPlus, IconUsers } from "../ui/icons";
import { ErrorState } from "../ui/parts";
import { Friends } from "./Friends";
import { ListEditor } from "./ListEditor";
import { type FlowMode, PlaceFlow } from "./PlaceFlow";
import { SessionGate } from "./session";
import { Settings } from "./Settings";
import { OwnerProvider, useFriends, useLists, usePlaces } from "./store";
import { Want } from "./Want";

const NONE: never[] = [];
const NO_FRIENDS: FriendLink[] = [];
const TABS = ["home", "want", "friends", "settings"] as const;
type Tab = (typeof TABS)[number];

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
  const tab: Tab = TABS.find((t) => t === params.get("tab")) ?? "home";
  const flowParam = params.get("f");
  const listParam = params.get("l");
  const editorParam = params.get("le");

  const placesQuery = usePlaces();
  const listsQuery = useLists();
  const places = placesQuery.data;
  const lists = listsQuery.data;
  // 中身が変わらなければ同じ配列のまま（行きたいの編集で、ホームを描き直さない）
  const went = usePlaces(selectWent).data ?? NONE;
  const want = usePlaces(selectWant).data ?? NONE;
  const friends = useFriends().data ?? NO_FRIENDS;

  const goTab = useCallback((t: Tab) => setParams({ tab: t === "home" ? null : t, p: null }), []);
  // ホームに居るときにもう一度押すと、開いているリストを閉じて最初の画面にもどる
  const goHome = () => (tab === "home" && listParam ? closeParams({ l: null, v: null, q: null, pf: null, a: null, g: null, s: null }) : goTab("home"));
  const editList = useCallback((id: string) => openParams({ le: id }), []);
  const edit = useCallback((p: OwnerPlace) => openParams({ f: `e:${p.id}` }), []);
  const went_ = useCallback((p: OwnerPlace) => openParams({ f: `w:${p.id}` }), []);
  const add = useCallback(() => openParams({ f: "new" }), []);

  const goFriends = useCallback(() => goTab("friends"), [goTab]);
  const ownerProps = useMemo(() => ({ friends, onEdit: edit, onWent: went_, onAdd: add, onEditList: editList, onGoFriends: goFriends }), [friends, edit, went_, add, editList, goFriends]);

  const mode: FlowMode | null = useMemo(() => {
    if (flowParam === "new") return { kind: "new", listId: tab === "home" && lists?.some((l) => l.id === listParam) ? listParam : null };
    const m = /^([ew]):(.+)$/.exec(flowParam ?? "");
    const place = m && places?.find((p) => p.id === m[2]);
    return m && place ? { kind: m[1] === "e" ? "edit" : "went", place } : null;
  }, [flowParam, places, lists, listParam, tab]);
  const editing = lists?.find((l) => l.id === editorParam);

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
          <Home
            places={went}
            lists={lists}
            photoUrl={ownerApi.photoUrl}
            active={tab === "home"}
            owner={ownerProps}
          />
        </Panel>
        <Panel active={tab === "want"}>
          <Want places={want} active={tab === "want"} onEdit={edit} onWent={went_} onGoFriends={goFriends} />
        </Panel>
        <Panel active={tab === "friends"}>
          <Friends onGoWant={() => goTab("want")} />
        </Panel>
        <Panel active={tab === "settings"}>
          <Settings />
        </Panel>
      </>
    );
  }

  return (
    <div className="app">
      <main className="panels">{content}</main>
      <nav className="tabbar" aria-label="メニュー">
        <TabButton active={tab === "home"} onClick={goHome} icon={<IconHome />} label="ホーム" />
        <TabButton active={tab === "want"} onClick={() => goTab("want")} icon={<IconHeart />} label="行きたい" />
        <button type="button" className="tab-add" onClick={add} aria-label="場所を追加">
          <IconPlus size={24} />
        </button>
        <TabButton active={tab === "friends"} onClick={() => goTab("friends")} icon={<IconUsers />} label="友達" />
        <TabButton active={tab === "settings"} onClick={() => goTab("settings")} icon={<IconGear />} label="設定" />
      </nav>
      {lists && places && (editorParam === "new" ? <ListEditor list={null} /> : editing && <ListEditor key={editing.id} list={editing} />)}
      {mode && <PlaceFlow key={flowParam} mode={mode} />}
      {flowParam && flowParam !== "new" && !mode && places && <FlowMissing />}
    </div>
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

function TabButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: ReactNode; label: string }) {
  return (
    <button type="button" className="tab" aria-current={active ? "page" : undefined} onClick={onClick}>
      <span className="tab-icon">{icon}</span>
      <span>{label}</span>
    </button>
  );
}
