import { useCallback, useMemo, useState } from "react";
import type { OwnerPlace } from "../../shared/types";
import { AreaBar } from "../book/AreaBar";
import { Detail } from "../book/Detail";
import { MapView } from "../book/MapView";
import { PlaceThumb } from "../book/PlaceThumb";
import { SearchBox } from "../book/SearchBox";
import { TagBar } from "../book/TagBar";
import { applyFilter } from "../lib/filter";
import { closeParams, openParams, setParams, useCloseStale, useParams } from "../lib/nav";
import { ownerApi } from "../lib/api";
import { EmptyState, Segmented, useHeight } from "../ui/parts";

interface Props {
  places: OwnerPlace[];
  active: boolean;
  onEdit: (p: OwnerPlace) => void;
  onWent: (p: OwnerPlace) => void;
  onGoFriends: () => void;
}

export function Want({ places, active, onEdit, onWent, onGoFriends }: Props) {
  const params = useParams();
  const view = params.get("wv") === "map" ? "map" : "list";
  // ホームの絞り込み（q / pf / a / g / s）とは別に持つ
  const filter = useMemo(() => ({ q: params.get("wq") ?? "", pref: params.get("wpf") ?? "", area: params.getAll("wa"), genre: params.getAll("wg"), scene: params.getAll("ws") }), [params]);
  const results = useMemo(() => applyFilter(places, filter) as OwnerPlace[], [places, filter]);
  const clear = () => setParams({ wq: null, wpf: null, wa: null, wg: null, ws: null });
  const detailId = params.get("p");
  const detail = active && detailId ? places.find((p) => p.id === detailId) : undefined;
  // 「行った！」にした場所は、ここから無くなる
  useCloseStale(active && detailId !== null && !detail, { p: null });
  const [selected, setSelected] = useState<string | null>(null);
  const [head, headH] = useHeight(64);
  const open = useCallback((id: string) => openParams({ p: id }), []);

  return (
    <div className="book" data-view={view === "map" ? "map" : "photo"}>
      <header ref={head} className="book-head">
        <div className="book-bar">
          <h1 className="page-title">
            行きたい <span className="page-count">{results.length}</span>
          </h1>
          <Segmented
            label="表示"
            value={view}
            onChange={(v) => setParams({ wv: v === "map" ? "map" : null })}
            options={[
              { value: "list", label: "一覧" },
              { value: "map", label: "地図" },
            ]}
          />
        </div>
        {places.length > 0 && (
          <div className="want-search">
            <SearchBox value={filter.q} onChange={(wq) => setParams({ wq })} />
          </div>
        )}
        <AreaBar places={places} filter={filter} onChange={(wpf, wa) => setParams({ wpf, wa })} />
        <TagBar places={places} filter={filter} onChange={(kind, names) => setParams({ [kind === "genre" ? "wg" : "ws"]: names })} onClear={() => setParams({ wq: null, wa: null, wg: null, ws: null })} />
      </header>

      <div className="book-scroll" inert={view === "map"} style={{ paddingTop: headH }}>
        {places.length === 0 ? (
          <EmptyState emoji="💭" title="行きたい場所はまだありません">
            <p>気になった店を「行きたい」で残せます。友達に聞いてみるのもおすすめです。</p>
            <button type="button" className="btn btn-soft" onClick={onGoFriends}>
              友達に聞いてみる
            </button>
          </EmptyState>
        ) : results.length === 0 ? (
          <EmptyState emoji="🔍" title="条件に合う場所がありません">
            <button type="button" className="btn btn-soft" onClick={clear}>
              条件をすべて外す
            </button>
          </EmptyState>
        ) : (
          <ul className="wlist">
            {results.map((p) => (
              <li key={p.id} className="wrow">
                <button type="button" className="wrow-hit" onClick={() => open(p.id)}>
                  <PlaceThumb place={p} photoUrl={ownerApi.photoUrl} className="wrow-thumb" />
                  <span className="wrow-text">
                    <span className="wrow-name">{p.name}</span>
                    {p.area && <span className="wrow-area">{p.area}</span>}
                    {(p.sourceName || p.reason) && (
                      <span className="wrow-reason">
                        {p.sourceName && <b>{p.sourceName}さんから</b>}
                        {p.reason}
                      </span>
                    )}
                  </span>
                </button>
                <button type="button" className="wrow-go" onClick={() => onWent(p)} aria-label={`${p.name}に行った`}>
                  行った！
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {view === "map" && active && (
        <MapView places={results} photoUrl={ownerApi.photoUrl} selectedId={selected} onSelect={setSelected} onOpen={open} topInset={headH} onFallback={() => setParams({ wv: null })} />
      )}
      {detail && <Detail place={detail} photoUrl={ownerApi.photoUrl} onClose={() => closeParams({ p: null })} onEdit={onEdit} onMarkWent={onWent} />}
    </div>
  );
}
