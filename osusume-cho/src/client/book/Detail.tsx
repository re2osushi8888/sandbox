import { t } from "../i18n";
import type { PhotoUrl } from "../lib/api";
import { useState } from "react";
import type { OwnerPlace } from "../../shared/types";
import { useBackToClose } from "../lib/nav";
import { type AnyPlace, isOwnerPlace, isWant, placeEmoji } from "../lib/filter";
import { formatMonth } from "../lib/format";
import { IconBookmark, IconClose, IconExternal, IconLock, IconPlus } from "../ui/icons";
import { Sheet, useSheetClose } from "../ui/Sheet";
import { Tag } from "../ui/parts";
import { CopyToWant } from "./CopyToWant";
import { PlaceMemoEditor } from "./Memos";
import { MiniMap } from "./MiniMap";
import { Viewer } from "./Viewer";

interface Props {
  place: AnyPlace;
  photoUrl: PhotoUrl;
  onClose: () => void;
  onEdit?: (p: OwnerPlace) => void;
  onMarkWent?: (p: OwnerPlace) => void;
  onAddToList?: (p: OwnerPlace) => void;
  onConfirmAi?: (p: OwnerPlace) => void;
}

function Content({ place, photoUrl, onEdit, onMarkWent, onAddToList, onConfirmAi }: Omit<Props, "onClose">) {
  const close = useSheetClose();
  const [index, setIndex] = useState(0);
  const [viewer, setViewer] = useState<number | null>(null);
  useBackToClose(viewer !== null, () => setViewer(null));
  const owner = isOwnerPlace(place) ? place : null;
  const want = isWant(place);
  const month = formatMonth(place.visitedMonth);
  const meta = [place.area, month && t.detail.wentIn(month)].filter(Boolean).join(t.separator);
  const located = place.lat !== null && place.lon !== null ? (place as AnyPlace & { lat: number; lon: number }) : null;

  return (
    <div className="detail">
      <button type="button" className="icon-btn icon-btn-float" onClick={close} aria-label={t.close}>
        <IconClose />
      </button>
      <div className="sheet-body">
        {place.photoIds.length > 0 ? (
          <div className="dphotos">
            <div
              className="dphotos-scroll"
              onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
              // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 横にスクロールする領域。キーボードの人が矢印で写真をめくれるよう、フォーカスできるようにする（WCAG 2.1.1）
              tabIndex={0}
              aria-label={t.detail.photosOf(place.name)}
            >
              {place.photoIds.map((id, i) => (
                <button
                  key={id}
                  type="button"
                  className="dphoto"
                  onClick={() => setViewer(i)}
                  aria-label={t.detail.openPhoto(i + 1)}
                  // 1枚目は、一覧で読み込み済みの小さな版を下に敷く。大きな版が届くまでの間も、枠は同じ大きさのまま絵が見える
                  style={i === 0 ? { backgroundImage: `url(${photoUrl(id, "small")})` } : undefined}
                >
                  <img src={photoUrl(id)} alt="" decoding="async" loading={i === 0 ? "eager" : "lazy"} draggable={false} />
                </button>
              ))}
            </div>
            {place.photoIds.length > 1 && (
              <>
                <span className="visually-hidden" aria-live="polite">
                  {index + 1} / {place.photoIds.length}
                </span>
                <span className="dots" aria-hidden="true">
                  {place.photoIds.map((id, i) => (
                    <i key={id} data-on={i === index} />
                  ))}
                </span>
              </>
            )}
          </div>
        ) : (
          <div className="dphotos dphotos-empty" aria-hidden="true">
            <span>{placeEmoji(place)}</span>
          </div>
        )}

        <div className="detail-main">
          <h2 className="detail-name">{place.name}</h2>
          {meta && <p className="detail-meta">{meta}</p>}
          {(owner || want) && (
            <div className="detail-badges">
              {want ? (
                <span className="badge-want">
                  <IconBookmark size={13} />
                  {t.want}
                </span>
              ) : owner?.visibility === "private" ? (
                <span className="badge-priv">
                  <IconLock size={13} />
                  {t.onlyMe}
                </span>
              ) : (
                <span className="badge-pub">{t.detail.shared}</span>
              )}
            </div>
          )}
          {owner?.ai && onConfirmAi && (
            <div className="ai-mark">
              <span className="ai-badge">{t.ai.addedBy(owner.ai.name)}</span>
              <button type="button" className="text-btn" onClick={() => onConfirmAi(owner)}>
                {t.ai.confirm}
              </button>
            </div>
          )}
          {(place.tags.genre.length > 0 || place.tags.scene.length > 0) && (
            <div className="tag-row">
              {place.tags.genre.map((t) => (
                <Tag key={`g${t}`} name={t} />
              ))}
              {place.tags.scene.map((t) => (
                <Tag key={`s${t}`} name={t} />
              ))}
            </div>
          )}
          {place.note && <p className="detail-note">{place.note}</p>}
          <PlaceMemoEditor placeId={place.id} />
          <CopyToWant placeId={place.id} />
          {owner?.status === "want" && (owner.reason || owner.sourceName) && (
            <div className="reason">
              <p className="reason-by">{owner.sourceName ? t.detail.from(owner.sourceName) : t.detail.reason}</p>
              {owner.reason && <p className="reason-text">{owner.reason}</p>}
            </div>
          )}
          {owner && owner.status === "went" && owner.reason && (
            <div className="reason">
              <p className="reason-by">{owner.sourceName ? t.detail.from(owner.sourceName) : t.detail.oldReason}</p>
              <p className="reason-text">{owner.reason}</p>
            </div>
          )}
          {located && <MiniMap place={located} />}
          {owner?.address && <p className="detail-address">{owner.address}</p>}
          <a className="btn btn-soft btn-block" href={place.mapsUrl} target="_blank" rel="noopener noreferrer">
            <IconExternal size={18} />
            {t.detail.openMaps}
          </a>
          {owner && (
            <div className="detail-actions">
              {owner.status === "want" && onMarkWent && (
                <button type="button" className="btn btn-primary btn-block" onClick={() => onMarkWent(owner)}>
                  {t.wentNow}
                </button>
              )}
              {onAddToList && (
                <button type="button" className="btn btn-soft btn-block" onClick={() => onAddToList(owner)}>
                  <IconPlus size={18} />
                  {t.addToList}
                </button>
              )}
              {onEdit && (
                <button type="button" className="btn btn-plain btn-block" onClick={() => onEdit(owner)}>
                  {t.detail.edit}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {viewer !== null && <Viewer ids={place.photoIds} start={viewer} photoUrl={photoUrl} name={place.name} onClose={() => setViewer(null)} />}
    </div>
  );
}

export function Detail({ onClose, ...rest }: Props) {
  return (
    <Sheet label={t.detail.label(rest.place.name)} onClose={onClose} className="detail-sheet">
      <Content {...rest} />
    </Sheet>
  );
}
