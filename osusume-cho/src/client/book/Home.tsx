import type { PhotoUrl } from "../lib/api";
import type { FriendLink, OwnerPlace, PlaceList } from "../../shared/types";
import { type AnyPlace, prefCounts, prefLabel } from "../lib/filter";
import { placesIn } from "../lib/lists";
import { closeParams, openParams, useCloseStale, useParams } from "../lib/nav";
import { IconChevron, IconPlus } from "../ui/icons";
import { EmptyState } from "../ui/parts";
import { Book } from "./Book";
import { ListPage } from "./ListPage";
import { PlaceThumb } from "./PlaceThumb";

/** 自分の画面だけの操作。友達の画面には渡さない */
export interface OwnerActions {
  friends: FriendLink[];
  onEdit: (p: OwnerPlace) => void;
  onWent: (p: OwnerPlace) => void;
  onAdd: () => void;
  onEditList: (id: string | "new") => void;
  onGoFriends: () => void;
}

interface Props {
  places: AnyPlace[];
  lists: PlaceList[];
  photoUrl: PhotoUrl;
  /** 友達の画面の見出しに出す、帳面の持ち主の名前 */
  ownerName?: string;
  owner?: OwnerActions;
  /** 隠れているタブでは詳細を出さない（URL の p は1つだけ） */
  active?: boolean;
}

// 押したタイルは隠れるので、キーボードと読み上げの位置を、開いた画面へ移す
const focusPanel = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

function PlacesRow({ name, count, onClick }: { name: string; count: number; onClick: () => void }) {
  return (
    <button type="button" className="row" onClick={onClick}>
      <span className="row-main">{name}</span>
      <span className="row-count">{count}</span>
      <IconChevron size={18} className="row-chev" />
    </button>
  );
}

/** 最初の画面。リストの下に県が並び、選ぶとその中の場所が出る。開いているものは URL の l に入る（all は全部の場所） */
export function Home({ places, lists, photoUrl, ownerName, owner, active = true }: Props) {
  const title = ownerName ? `${ownerName}さんのおすすめ帳` : "おすすめ帳";
  const opened = useParams().get("l");
  const list = lists.find((l) => l.id === opened);
  const back = () => closeParams({ l: null, v: null, q: null, pf: null, a: null, g: null, s: null });

  // 消えたリスト（友達には、見えなくなったリスト）を指したままの URL は外す
  useCloseStale(active && opened !== null && opened !== "all" && !list, { l: null, v: null, p: null });

  // リストがまだ無いとき、友達にはすぐ場所を見せる
  if (!owner && lists.length === 0) return <Book title={title} places={places} photoUrl={photoUrl} active={active} />;

  const open = (id: string) => openParams({ l: id, v: null });
  const prefs = prefCounts(places);
  const inside = list !== undefined || opened === "all";

  return (
    <>
      {/* リストを開いている間も残しておく（もどったとき、スクロール位置が変わらない） */}
      <div className="panel home" data-active={!inside} inert={inside} aria-hidden={inside}>
        <h1 className="home-title">{title}</h1>
        {places.length === 0 && lists.length === 0 ? (
          <EmptyState emoji="📸" title="まだ行った場所がありません">
            <p>行った店や景色を、写真と一言で残せます。</p>
            <button type="button" className="btn btn-primary" onClick={owner?.onAdd}>
              最初の場所を追加する
            </button>
          </EmptyState>
        ) : (
          <>
            <ul className="tiles">
              {lists.map((l, i) => {
                const inList = placesIn(l, places);
                const cover = inList.find((p) => p.photoIds.length > 0) ?? inList[0];
                return (
                  <li key={l.id}>
                    <button type="button" className="tile" onClick={() => open(l.id)}>
                      {cover ? <PlaceThumb place={cover} photoUrl={photoUrl} className="tile-cover" load={i === 0 ? "high" : i < 2 ? "eager" : "lazy"} /> : <span className="tile-cover" />}
                      <span className="tile-name">{l.name}</span>
                      <span className="tile-count">{inList.length}か所</span>
                    </button>
                  </li>
                );
              })}
              {owner && (
                <li>
                  <button type="button" className="tile" onClick={() => owner.onEditList("new")}>
                    <span className="tile-cover tile-new">
                      <IconPlus size={26} />
                    </span>
                    <span className="tile-name">リストを作る</span>
                  </button>
                </li>
              )}
            </ul>
            <ul className="rows home-rows">
              {prefs.map(({ pref, count }) => (
                <li key={pref}>
                  <PlacesRow name={prefLabel(pref)} count={count} onClick={() => openParams({ l: "all", pf: pref, v: null })} />
                </li>
              ))}
              {/* 県が1つだけなら、中身は同じなので出さない */}
              {prefs.length !== 1 && (
                <li>
                  <PlacesRow name="すべての場所" count={places.length} onClick={() => open("all")} />
                </li>
              )}
            </ul>
          </>
        )}
      </div>

      {inside && (
        <div key={opened} ref={focusPanel} tabIndex={-1} className="panel panel-open">
          {list ? (
            <ListPage list={list} places={placesIn(list, places)} photoUrl={photoUrl} owner={owner} active={active} onBack={back} />
          ) : (
            <Book places={places} photoUrl={photoUrl} owner={owner} active={active} onBack={back} />
          )}
        </div>
      )}
    </>
  );
}
