import type { PhotoUrl } from "../lib/api";
import { useCallback, useState } from "react";
import type { PlaceList } from "../../shared/types";
import { type AnyPlace, isOwnerPlace } from "../lib/filter";
import { closeParams, openParams, setParams, useCloseStale, useParams } from "../lib/nav";
import { visibleToFriends } from "../lib/sendFilter";
import { IconBack, IconLock, IconShare } from "../ui/icons";
import { EmptyState, Segmented, useHeight } from "../ui/parts";
import { Detail } from "./Detail";
import type { OwnerActions } from "./Home";
import { MapView } from "./MapView";
import { PlaceThumb } from "./PlaceThumb";
import { SendLink } from "./SendLink";

interface Props {
  list: PlaceList;
  /** リストの並び順 */
  places: AnyPlace[];
  photoUrl: PhotoUrl;
  owner?: OwnerActions;
  active: boolean;
  onBack: () => void;
}

/** リストの中。場所が 1, 2, 3… と並び、地図のピンにも同じ番号が付く */
export function ListPage({ list, places, photoUrl, owner, active, onBack }: Props) {
  const params = useParams();
  const view = params.get("v") === "map" ? "map" : "list";
  const detailId = params.get("p");
  const detail = active && detailId ? places.find((p) => p.id === detailId) : undefined;
  const [head, headH] = useHeight(108);
  const [selected, setSelected] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const open = useCallback((id: string) => openParams({ p: id }), []);
  const visible = visibleToFriends(places).length;

  // 消えた場所や、リストから外した場所を指したままの URL は外す
  useCloseStale(active && detailId !== null && !detail, { p: null });

  return (
    <div className="book" data-view={view}>
      <header ref={head} className="book-head">
        <div className="list-bar">
          <button type="button" className="icon-btn" onClick={onBack} aria-label="リスト一覧にもどる">
            <IconBack />
          </button>
          <Segmented
            label="表示"
            value={view}
            onChange={(v) => setParams({ v: v === "map" ? "map" : null })}
            options={[
              { value: "list", label: "一覧" },
              { value: "map", label: "地図" },
            ]}
          />
          {owner && (
            <>
              <button type="button" className="icon-btn" onClick={() => setSending(true)} aria-label="このリストを友達に送る">
                <IconShare size={20} />
              </button>
              <button type="button" className="text-btn" onClick={() => owner.onEditList(list.id)}>
                編集
              </button>
            </>
          )}
        </div>
        <div className="list-head">
          <h1 className="list-title">{list.name}</h1>
          <p className="list-meta">
            {places.length}か所
            {owner && places.length > 0 && (visible === 0 ? "・友達には見えません" : visible < places.length && `・友達には${visible}か所`)}
          </p>
        </div>
      </header>

      <div className="book-scroll" inert={view === "map"} style={{ paddingTop: headH }}>
        {places.length === 0 ? (
          <EmptyState emoji="📍" title="まだ場所が入っていません">
            {owner && (
              <button type="button" className="btn btn-primary" onClick={() => owner.onEditList(list.id)}>
                場所を入れる
              </button>
            )}
          </EmptyState>
        ) : (
          <ol className="prows">
            {places.map((p, i) => (
              <li key={p.id}>
                <button type="button" className="prow" onClick={() => open(p.id)}>
                  <span className="prow-num">{i + 1}</span>
                  <PlaceThumb place={p} photoUrl={photoUrl} className="prow-thumb" load={i === 0 ? "high" : i < 4 ? "eager" : "lazy"} />
                  <span className="prow-text">
                    <span className="prow-name">{p.name}</span>
                    <span className="prow-area">
                      {isOwnerPlace(p) && p.visibility === "private" && <IconLock size={12} aria-hidden={false} role="img" aria-label="自分だけ" />}
                      {p.area}
                    </span>
                    {p.note && <span className="prow-note">{p.note}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>

      {view === "map" && (
        <MapView places={places} photoUrl={photoUrl} selectedId={selected} onSelect={setSelected} onOpen={open} topInset={headH} numbered onFallback={() => setParams({ v: null })} />
      )}
      {detail && <Detail place={detail} photoUrl={photoUrl} onClose={() => closeParams({ p: null })} onEdit={owner?.onEdit} onMarkWent={owner?.onWent} />}
      {sending && owner && (
        <SendLink title="このリストを送る" query={`?l=${encodeURIComponent(list.id)}`} count={visible} friends={owner.friends} onClose={() => setSending(false)} onGoFriends={owner.onGoFriends}>
          {visible === 0
            ? "このリストには、友達に見える場所がまだありません。場所の編集で「友達みんな」にすると、リストも友達に見えるようになります。"
            : `リストの名前と、「友達みんな」に公開した${visible}か所が見えます。`}
        </SendLink>
      )}
    </div>
  );
}
