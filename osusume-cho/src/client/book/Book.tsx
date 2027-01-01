import type { PhotoUrl } from "../lib/api";
import { useCallback, useMemo, useState } from "react";
import { applyFilter, filterFromParams, isFiltering, type AnyPlace } from "../lib/filter";
import { closeParams, openParams, setParams, useCloseStale, useParams } from "../lib/nav";
import { IconBack, IconShare } from "../ui/icons";
import { EmptyState, Segmented, Skeleton, useHeight } from "../ui/parts";
import { AreaBar } from "./AreaBar";
import { Detail } from "./Detail";
import type { OwnerActions } from "./Home";
import { MapView } from "./MapView";
import { PhotoGrid } from "./PhotoGrid";
import { SearchBox } from "./SearchBox";
import { SendFilter } from "./SendFilter";
import { TagBar } from "./TagBar";

type View = "photo" | "map";

interface BookProps {
  /** 最初の画面になるとき（onBack が無いとき）の見出し */
  title?: string;
  places: AnyPlace[];
  photoUrl: PhotoUrl;
  /** 友達の画面には出ない操作（編集、「自分だけ」の印、この条件で送る）を足す */
  owner?: OwnerActions;
  active: boolean;
  /** リスト一覧へもどる。リストが無い友達の画面では、ここが最初の画面なので付けない */
  onBack?: () => void;
}

/** すべての場所。検索・県とエリア・タグで絞り込める */
export function Book({ title, places, photoUrl, owner, active, onBack }: BookProps) {
  const params = useParams();
  const view: View = params.get("v") === "map" ? "map" : "photo";
  const filter = useMemo(() => filterFromParams(params), [params]);
  const filtering = isFiltering(filter);
  const detailId = params.get("p");
  const detail = active && detailId ? places.find((p) => p.id === detailId) : undefined;

  const results = useMemo(() => applyFilter(places, filter), [places, filter]);

  const [head, headH] = useHeight(120);

  const [selected, setSelected] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const clear = () => setParams({ q: null, pf: null, a: null, g: null, s: null });
  const setView = (v: View) => setParams({ v: v === "map" ? "map" : null });
  const openDetail = useCallback((id: string) => openParams({ p: id }), []);

  // 消えた場所を指したままの URL は外す
  useCloseStale(active && detailId !== null && !detail, { p: null });

  return (
    <div className="book" data-view={view}>
      <header ref={head} className="book-head">
        {!onBack && <h1 className="home-title">{title}</h1>}
        <div className="book-bar">
          {onBack && (
            <button type="button" className="icon-btn book-back" onClick={onBack} aria-label="リスト一覧にもどる">
              <IconBack />
            </button>
          )}
          <SearchBox value={filter.q} onChange={(q) => setParams({ q })} />
          <Segmented
            label="表示"
            value={view}
            onChange={setView}
            options={[
              { value: "photo", label: "写真" },
              { value: "map", label: "地図" },
            ]}
          />
        </div>
        <AreaBar places={places} filter={filter} onChange={(pf, a) => setParams({ pf, a })} />
        <TagBar places={places} filter={filter} onChange={(kind, names) => setParams({ [kind === "genre" ? "g" : "s"]: names })} onClear={() => setParams({ q: null, a: null, g: null, s: null })} />
        {filtering && (
          <div className="summary">
            <span className="summary-count" aria-live="polite">
              {results.length}か所
            </span>
            {owner && results.length > 0 && (
              <button type="button" className="summary-send" onClick={() => setSending(true)}>
                <IconShare size={15} />
                この条件で送る
              </button>
            )}
          </div>
        )}
      </header>

      <div className="book-scroll" inert={view === "map"} style={{ paddingTop: headH }}>
        {places.length === 0 ? (
          owner ? (
            <EmptyState emoji="📸" title="まだ行った場所がありません">
              <p>行った店や景色を、写真と一言で残せます。</p>
              <button type="button" className="btn btn-primary" onClick={owner.onAdd}>
                最初の場所を追加する
              </button>
            </EmptyState>
          ) : (
            <EmptyState emoji="🍃" title="まだ見せられる場所がありません">
              <p>しばらくしてからまた開いてみてください。</p>
            </EmptyState>
          )
        ) : results.length === 0 ? (
          <EmptyState emoji="🔍" title="条件に合う場所がありません">
            <button type="button" className="btn btn-soft" onClick={clear}>
              条件をすべて外す
            </button>
          </EmptyState>
        ) : (
          <PhotoGrid places={results} photoUrl={photoUrl} onOpen={openDetail} />
        )}
      </div>

      {view === "map" && (
        <MapView
          places={results}
          photoUrl={photoUrl}
          selectedId={selected}
          onSelect={setSelected}
          onOpen={openDetail}
          topInset={headH}
          onFallback={() => setView("photo")}
        />
      )}

      {detail && (
        <Detail
          place={detail}
          photoUrl={photoUrl}
          onClose={() => closeParams({ p: null })}
          onEdit={owner?.onEdit}
          onMarkWent={owner?.onWent}
        />
      )}
      {sending && owner && <SendFilter places={places} filter={filter} friends={owner.friends} onClose={() => setSending(false)} onGoFriends={owner.onGoFriends} />}
    </div>
  );
}

export function BookSkeleton() {
  return (
    <div className="home panel" aria-busy="true" aria-label="読み込み中">
      <h1 className="home-title">おすすめ帳</h1>
      <div className="tiles">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="tile">
            <Skeleton className="tile-cover" />
            <Skeleton className="sk-line sk-short" />
          </div>
        ))}
      </div>
    </div>
  );
}
