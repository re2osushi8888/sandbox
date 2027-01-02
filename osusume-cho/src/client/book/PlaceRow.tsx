import { t } from "../i18n";
import type { PhotoUrl } from "../lib/api";
import { type AnyPlace, isOwnerPlace, isWant } from "../lib/filter";
import { IconBookmark, IconCheck, IconLock } from "../ui/icons";
import { CopyRowButton } from "./CopyToWant";
import { MemoLine } from "./Memos";
import { PlaceThumb } from "./PlaceThumb";

interface Props {
  place: AnyPlace;
  photoUrl: PhotoUrl;
  selected: boolean;
  /** リストの中の番号 */
  number?: number;
  index: number;
  onOpen: (id: string) => void;
}

export function PlaceRow({ place, photoUrl, selected, number, index, onOpen }: Props) {
  const own = isOwnerPlace(place) ? place : null;
  const want = isWant(place);
  // 行きたい場所は、一言が無ければ、気になった理由を出す
  const line = place.note || (own?.status === "want" ? [own.sourceName && t.wantPage.from(own.sourceName), own.reason].filter(Boolean).join(" ") : "");
  return (
    <li className="brow" data-id={place.id} data-selected={selected}>
      <button type="button" className="brow-hit" aria-current={selected ? "true" : undefined} onClick={() => onOpen(place.id)}>
        <PlaceThumb place={place} photoUrl={photoUrl} className="brow-thumb" load={index === 0 ? "high" : index < 3 ? "eager" : "lazy"} />
        <span className="brow-text">
          <span className="brow-name">
            {number !== undefined && <span className="brow-num">{number}</span>}
            {place.name}
          </span>
          {line && <span className="brow-note">{line}</span>}
          <MemoLine placeId={place.id} />
          <span className="brow-meta">
            {(own || want) && (
              <span className={`brow-status brow-${want ? "want" : "went"}`}>
                {want ? <IconBookmark size={13} /> : <IconCheck size={13} />}
                {want ? t.want : t.went}
              </span>
            )}
            {own?.status === "went" && own.visibility === "private" && <IconLock size={12} aria-hidden={false} role="img" aria-label={t.onlyMe} />}
            {place.area && <span className="brow-area">{place.area}</span>}
          </span>
        </span>
      </button>
      <CopyRowButton placeId={place.id} />
    </li>
  );
}
