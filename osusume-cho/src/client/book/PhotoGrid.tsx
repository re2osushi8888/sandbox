import type { PhotoUrl } from "../lib/api";
import { useState } from "react";
import { type AnyPlace, isOwnerPlace, placeEmoji } from "../lib/filter";
import { store } from "../lib/device";
import { IconLock } from "../ui/icons";

// 写真の縦横の比は、読み込むまで分からない。1度読んだものは覚えておき、次からは枠の大きさが変わらないようにする
const RATIO_KEY = "osusume:ratios";
const ratios: Record<string, number> = store.get(RATIO_KEY) ?? {};
const DEFAULT_RATIO = 0.8;
const clampRatio = (r: number) => Math.min(1.4, Math.max(0.72, r));

function remember(id: string, ratio: number) {
  ratios[id] = Math.round(ratio * 100) / 100;
  const keys = Object.keys(ratios);
  if (keys.length > 600) for (const k of keys.slice(0, 100)) delete ratios[k];
  store.set(RATIO_KEY, ratios);
}

function Card({ place, photoUrl, onOpen, index }: { place: AnyPlace; photoUrl: PhotoUrl; onOpen: (id: string) => void; index: number }) {
  const photo = place.photoIds[0];
  const [ratio, setRatio] = useState(() => (photo ? ratios[photo] : undefined));
  const priv = isOwnerPlace(place) && place.visibility === "private";
  const aspect = clampRatio(ratio ?? DEFAULT_RATIO);

  return (
    <article className="pcard">
      <button type="button" className="pcard-hit" onClick={() => onOpen(place.id)}>
        <span className="pcard-media" style={{ aspectRatio: photo ? aspect : 1.25 }}>
          {photo ? (
            <img
              src={photoUrl(photo, "small")}
              alt=""
              // 最初の1行（2枚）は lazy にしない。いちばん上は優先して読む
              loading={index < 2 ? "eager" : "lazy"}
              fetchPriority={index === 0 ? "high" : undefined}
              decoding="async"
              onLoad={(e) => {
                const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                if (w && h && ratios[photo] !== Math.round((w / h) * 100) / 100) {
                  remember(photo, w / h);
                  setRatio(w / h);
                }
              }}
            />
          ) : (
            <span className="pcard-emoji" aria-hidden="true">
              {placeEmoji(place)}
            </span>
          )}
          {priv && (
            <span className="badge badge-private">
              <IconLock size={13} aria-hidden={false} role="img" aria-label="自分だけ" />
            </span>
          )}
        </span>
        <span className="pcard-body">
          <span className="pcard-name">{place.name}</span>
          {place.note && <span className="pcard-note">{place.note}</span>}
        </span>
      </button>
    </article>
  );
}

export function PhotoGrid({ places, photoUrl, onOpen }: { places: AnyPlace[]; photoUrl: PhotoUrl; onOpen: (id: string) => void }) {
  // 2列。写真の縦横が混ざっても見やすく、1画面に4〜5か所並ぶ（1列の大きなフィードと見比べて、100件を見渡せるこちらにした）。
  // 左右に交互に並べるので、あとから写真の大きさが分かっても、カードが列を移らない
  const cols: { place: AnyPlace; index: number }[][] = [[], []];
  places.forEach((place, index) => cols[index % 2]!.push({ place, index }));
  return (
    <div className="pgrid">
      {cols.map((list, i) => (
        <div key={i} className="pcol">
          {list.map(({ place, index }) => (
            <Card key={place.id} place={place} index={index} photoUrl={photoUrl} onOpen={onOpen} />
          ))}
        </div>
      ))}
    </div>
  );
}
