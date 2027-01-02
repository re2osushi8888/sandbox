import { type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FriendLink, OwnerPlace, PlaceList } from "../../shared/types";
import { t } from "../i18n";
import type { PhotoUrl } from "../lib/api";
import { type AnyPlace, applyFilter, type Bounds, filterFromParams, isFiltering, isOwnerPlace, isWant } from "../lib/filter";
import { placesIn } from "../lib/lists";
import { closeParams, openParams, setParams, useCloseStale, useParams } from "../lib/nav";
import { visibleInListLink } from "../lib/sendFilter";
import { type Snap, snapFromParam, snapHeights, snapToParam } from "../lib/sheet";
import { IconBack, IconChevron, IconMap, IconPlus, IconShare } from "../ui/icons";
import { Sheet } from "../ui/Sheet";
import { EmptyState, Skeleton, toneOf } from "../ui/parts";
import { BottomSheet } from "./BottomSheet";
import { Detail } from "./Detail";
import { CLEAR_FILTERS, FilterBar } from "./FilterBar";
import { MapView, type PinKind } from "./MapView";
import { PlaceRow } from "./PlaceRow";
import { SearchBox } from "./SearchBox";
import { SendFilter } from "./SendFilter.later";

/** 自分の画面だけの操作。友達の画面には渡さない */
export interface OwnerActions {
  friends: FriendLink[];
  onEdit: (p: OwnerPlace) => void;
  onWent: (p: OwnerPlace) => void;
  onAddToList: (p: OwnerPlace) => void;
  onAdd: () => void;
  onEditList: (id: string) => void;
  /** リストを送る画面。"pick" は、どれを送るか選ぶところから */
  onShareList: (id: string) => void;
  onGoFriends: () => void;
  /** AI が追加したもの。確認待ちと、まとめて確認する画面 */
  ai: {
    waiting: readonly { listId: string; placeId: string }[];
    review: () => void;
    confirm: (p: OwnerPlace) => void;
    /** 開いているリストの確認待ち */
    banner: (listId: string) => ReactNode;
  };
}

interface Props {
  places: AnyPlace[];
  lists: PlaceList[];
  photoUrl: PhotoUrl;
  /** 友達の帳面の持ち主の名前 */
  ownerName?: string;
  /** リスト1つのリンクの画面。このリストだけを番号付きで出し、ほかのリストへは行けない */
  only?: PlaceList;
  /** 友達の帳面の見出し。無ければ持ち主の名前から作る */
  title?: string;
  owner?: OwnerActions;
  /** 一覧の行の前と後ろに置くもの（保存のボタン、リストのメモ） */
  before?: ReactNode;
  after?: ReactNode;
  /** 見出しの右に置くもの（丸い自分のアイコン、言語のボタン） */
  trailing?: ReactNode;
  /** 友達の帳面で、戻る先があるとき */
  onBack?: () => void;
  /** 隠れているタブでは詳細を出さない（URL の p は1つだけ） */
  active?: boolean;
}

const initialOf = (name: string | undefined) => [...(name ?? "")][0] ?? "★";

/**
 * 地図と一覧を1画面に出す。自分の地図、リストの中、友達の帳面が同じ部品。
 * 高さ（sh）、選んだ場所（sel）、絞り込みは URL に入れる
 */
export function Book({ places: all, lists, photoUrl, ownerName, only, title, owner, before, after, trailing, onBack, active = true }: Props) {
  const params = useParams();
  const opened = params.get("l");
  const list = only ?? lists.find((l) => l.id === opened);
  const filter = useMemo(() => filterFromParams(params), [params]);
  const snap = snapFromParam(params.get("sh"));
  const selected = params.get("sel");
  const detailId = params.get("p");

  const source = useMemo(() => (list ? placesIn(list, all) : all), [list, all]);
  // 地図を動かす範囲は、「このエリアで絞る」を除いた結果で決める（絞った瞬間に地図が動かないように）
  const fitted = useMemo(() => (list ? source : applyFilter(source, { ...filter, bounds: null })), [list, source, filter]);
  const results = useMemo(() => (list ? source : applyFilter(source, filter)), [list, source, filter]);
  // 入れるリストを選んでいる間（la）は、いま開いているリストから外しても、詳細を残す（閉じると、戻したときに選ぶ画面の上に出る）
  const detail = active && detailId ? (params.has("la") ? all : source).find((p) => p.id === detailId) : undefined;

  // 消えた場所やリストを指したままの URL は外す
  useCloseStale(active && opened !== null && opened !== "all" && !list, { l: null, p: null });
  useCloseStale(active && detailId !== null && !detail, { p: null });

  const friend = !owner;
  const kindOf = useCallback(
    (p: AnyPlace): PinKind => {
      if (list) return { number: source.indexOf(p) + 1, want: isWant(p) };
      return isOwnerPlace(p) && !friend ? p.status : { initial: initialOf(ownerName) };
    },
    [list, source, friend, ownerName],
  );

  // 検索欄に入る前の高さ。電話のキーボードに結果が隠れないよう、入っている間は全体にする
  const beforeSearch = useRef<Snap | null>(null);
  const restore = useRef(0);
  const setSnap = (next: Snap) => {
    beforeSearch.current = null;
    setParams({ sh: snapToParam(next) });
  };
  const searchFocus = () => {
    clearTimeout(restore.current);
    if (snap === "full") return;
    beforeSearch.current = snap;
    setParams({ sh: "full" });
  };
  // 空のまま欄を離れたら、前の高さへ。離れるきっかけが行や見出しを押したことなら、その押した動きが先（あとで戻す。すぐ動かすと、指の下がずれる）
  const searchLeave = (empty: boolean) => {
    if (!empty) return;
    restore.current = window.setTimeout(() => beforeSearch.current && setSnap(beforeSearch.current), 250);
  };
  useEffect(() => () => clearTimeout(restore.current), []);
  const select = (id: string | null) => {
    beforeSearch.current = null;
    setParams(id ? { sel: id, sh: null } : { sel: null });
  };
  const open = (id: string) => {
    beforeSearch.current = null;
    // 閉じたとき、選んだピンが地図に見えるように、全体に広げた一覧は半分に戻してから開く
    setParams({ sel: id, sh: snap === "full" ? null : params.get("sh") });
    openParams({ p: id });
  };

  const listRef = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = listRef.current;
    const row = selected ? box?.querySelector<HTMLElement>(`[data-id="${CSS.escape(selected)}"]`) : null;
    if (box && row) box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top;
  }, [selected]);

  /** 地図の上で隠れている幅。ピンはこの内側に寄せる */
  const insets = useCallback(() => {
    const el = root.current;
    const sheet = el?.querySelector<HTMLElement>(".msheet");
    const top = el?.querySelector<HTMLElement>(".mtop");
    const at = snapFromParam(new URLSearchParams(location.search).get("sh"));
    return { top: top ? top.offsetTop + top.offsetHeight : 60, bottom: sheet ? snapHeights(sheet.offsetHeight)[at === "peek" ? "peek" : "half"] : 0 };
  }, []);

  // 地図は、この画面を最初に見せるときに作る。隠れたタブでは作らない
  const [mapWanted, setMapWanted] = useState(active);
  if (active && !mapWanted) setMapWanted(true);

  const [panned, setPanned] = useState<Bounds | null>(null);
  const [sending, setSending] = useState(false);
  const picking = owner !== undefined ? params.has("lp") : params.has("lp") && lists.length > 0;

  const visible = list ? visibleInListLink(source).length : 0;
  const heading = title ?? (ownerName ? t.bookTitle(ownerName) : t.appName);

  return (
    <div ref={root} className="mapbook" data-snap={snap} data-tone={friend ? toneOf(ownerName ?? "") : undefined}>
      <div className="mapbook-map" inert={snap === "full"}>
        {mapWanted && (
          <MapView
            places={results}
            fitPlaces={fitted}
            kindOf={kindOf}
            selectedId={selected}
            onSelect={select}
            onPanned={list ? undefined : setPanned}
            insets={insets}
            onFallback={() => setSnap("full")}
          />
        )}
      </div>

      <div className="mtop">
        {only ? (
          <div className="mtitle">
            {onBack && (
              <button type="button" className="icon-btn" aria-label={t.back} onClick={onBack}>
                <IconBack />
              </button>
            )}
            <span className="mavatar" aria-hidden="true">
              {initialOf(ownerName)}
            </span>
            <div className="mtitle-text lshare-head">
              <h1>{only.name}</h1>
              {ownerName && <p>{t.bookTitle(ownerName)}</p>}
            </div>
            {trailing}
          </div>
        ) : list ? (
          <div className="mtitle">
            <button type="button" className="icon-btn" aria-label={t.back} onClick={() => closeParams({ l: null, sel: null, p: null })}>
              <IconBack />
            </button>
            <h1 className="mtitle-text">{list.name}</h1>
            {owner && (
              <>
                <button type="button" className="lshare-send" onClick={() => owner.onShareList(list.id)}>
                  <IconShare size={16} />
                  {t.listShare.send}
                </button>
                <button type="button" className="text-btn" onClick={() => owner.onEditList(list.id)}>
                  {t.listPage.edit}
                </button>
              </>
            )}
          </div>
        ) : friend ? (
          <div className="mtitle">
            {onBack && (
              <button type="button" className="icon-btn" aria-label={t.back} onClick={onBack}>
                <IconBack />
              </button>
            )}
            <span className="mavatar" aria-hidden="true">
              {initialOf(ownerName)}
            </span>
            <h1 className="mtitle-text">{heading}</h1>
            {trailing}
          </div>
        ) : (
          <div className="mbar">
            <h1 className="visually-hidden">{t.nav.home}</h1>
            <SearchBox value={filter.q} onChange={(q) => setParams({ q })} onFocus={searchFocus} onLeave={searchLeave} />
            {trailing}
          </div>
        )}
        {panned && !list && snap !== "full" && (
          <button
            type="button"
            className="marea"
            onClick={() => {
              setParams({ bb: panned.map((n) => n.toFixed(5)).join(",") });
              setPanned(null);
            }}
          >
            {t.sheet.searchArea}
          </button>
        )}
      </div>

      <BottomSheet
        snap={snap}
        onSnap={setSnap}
        listRef={listRef}
        head={
          !list && source.length > 0 ? (
            <FilterBar places={source} filter={filter} status={!friend} open={active ? params.get("fs") : null} review={owner && { waiting: owner.ai.waiting.length, open: owner.ai.review }} onLists={owner || lists.length > 0 ? () => openParams({ lp: "1" }) : undefined} />
          ) : null
        }
      >
        {list ? (
          <>
            <p className="msheet-summary">
              {t.places(source.length)}
              {owner && source.length > 0 && (visible === 0 ? t.listPage.hidden : visible < source.length && t.listPage.partly(visible))}
            </p>
            {owner?.ai.banner(list.id)}
          </>
        ) : friend ? (
          source.length > 0 && (
            <>
              <div className="msheet-search">
                <SearchBox value={filter.q} onChange={(q) => setParams({ q })} onFocus={searchFocus} onLeave={searchLeave} />
              </div>
              <p className="msheet-summary" aria-live="polite">
                {t.places(results.length)}
              </p>
            </>
          )
        ) : (
          isFiltering(filter) && (
            <div className="msheet-summary">
              <span aria-live="polite">{t.places(results.length)}</span>
              {filter.ai && owner && (
                <button type="button" className="summary-send" onClick={owner.ai.review}>
                  {t.ai.review}
                </button>
              )}
              {!filter.ai && filter.status !== "want" && results.length > 0 && (
                <button type="button" className="summary-send" onClick={() => setSending(true)}>
                  <IconShare size={15} />
                  {t.send.filterTitle}
                </button>
              )}
            </div>
          )
        )}

        {before}
        {source.length === 0 ? (
          list ? (
            <EmptyState emoji="📍" title={t.listPage.emptyTitle}>
              {owner && (
                <button type="button" className="btn btn-primary" onClick={() => owner.onEditList(list.id)}>
                  {t.listPage.addPlaces}
                </button>
              )}
            </EmptyState>
          ) : owner ? (
            <div className="msheet-empty">
              <h2 className="empty-title">{t.home.emptyTitle}</h2>
              <p className="empty-body">{t.home.emptyBody}</p>
              <button type="button" className="btn btn-primary btn-lg btn-block" onClick={owner.onAdd}>
                <IconPlus size={20} />
                {t.home.addFirst}
              </button>
            </div>
          ) : (
            <EmptyState emoji="🍃" title={t.home.friendEmptyTitle}>
              <p>{t.home.friendEmptyBody}</p>
            </EmptyState>
          )
        ) : results.length === 0 ? (
          <EmptyState emoji="🔍" title={t.noMatch}>
            <button type="button" className="btn btn-soft" onClick={() => setParams(CLEAR_FILTERS)}>
              {t.clearAll}
            </button>
          </EmptyState>
        ) : (
          <ul className="brows">
            {results.map((p, i) => (
              <PlaceRow key={p.id} place={p} index={i} number={list ? i + 1 : undefined} photoUrl={photoUrl} selected={p.id === selected} onOpen={open} />
            ))}
          </ul>
        )}
        {after}
      </BottomSheet>

      {snap === "full" && (
        <button type="button" className="tomap" onClick={() => setSnap("half")}>
          <IconMap size={18} />
          {t.sheet.showMap}
        </button>
      )}

      {active && picking && (
        <Sheet label={t.sheet.lists} onClose={() => closeParams({ lp: null })} className="small-sheet">
          <div className="sheet-body pad">
            <h2 className="sheet-title">{t.sheet.lists}</h2>
            <ul className="rows">
              {lists.map((l) => (
                <li key={l.id} className="lshare-row">
                  {/* 選ぶ画面の履歴は、開くリストに置き換える。もどると、地図に戻る */}
                  <button type="button" className="row" onClick={() => setParams({ ...CLEAR_FILTERS, lp: null, sel: null, l: l.id })}>
                    <span className="row-main">{l.name}</span>
                    {owner?.ai.waiting.some((w) => w.listId === l.id) && <span className="ai-badge">{t.ai.waiting}</span>}
                    <span className="row-count">{placesIn(l, all).length}</span>
                    <IconChevron size={18} className="row-chev" />
                  </button>
                  {owner && (
                    <button type="button" className="lshare-send" aria-label={t.listShare.sendFor(l.name)} onClick={() => setParams({ lp: null, ls: l.id })}>
                      <IconShare size={16} />
                      {t.listShare.send}
                    </button>
                  )}
                </li>
              ))}
              {owner && (
                <li>
                  <button type="button" className="row" onClick={() => setParams({ lp: null, le: "new" })}>
                    <IconPlus size={18} />
                    <span className="row-main">{t.home.newList}</span>
                  </button>
                </li>
              )}
            </ul>
          </div>
        </Sheet>
      )}
      {detail && <Detail place={detail} photoUrl={photoUrl} onClose={() => closeParams({ p: null })} onEdit={owner?.onEdit} onMarkWent={owner?.onWent} onAddToList={owner?.onAddToList} onConfirmAi={owner?.ai.confirm} />}
      {sending && owner && (
        <Suspense fallback={null}>
          <SendFilter places={all} filter={filter} friends={owner.friends} onClose={() => setSending(false)} onGoFriends={owner.onGoFriends} />
        </Suspense>
      )}
    </div>
  );
}

/** 読み込むまでの枠。地図の場所と一覧の場所を、先に出す */
export function BookSkeleton() {
  return (
    <div className="mapbook" data-snap="half" aria-busy="true" aria-label={t.loading}>
      <div className="mapbook-map map-loading-static" />
      <div className="msheet">
        <div className="msheet-handle">
          <span className="msheet-grip" />
        </div>
        <div className="msheet-list">
          {[0, 1, 2].map((i) => (
            <div key={i} className="brow-sk">
              <Skeleton className="brow-thumb" />
              <div className="brow-sk-text">
                <Skeleton className="sk-line" />
                <Skeleton className="sk-line sk-short" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
