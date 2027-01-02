import type { Map as MlMap } from "maplibre-gl";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { t } from "../i18n";
import { type AnyPlace, placeEmoji } from "../lib/filter";
import { createMap, loadMapLibre, webglAvailable } from "../lib/maplibre";

/** 詳細の小さな地図。動かせない（スクロールのじゃまをしない） */
export function MiniMap({ place }: { place: AnyPlace & { lat: number; lon: number } }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(() => !webglAvailable());
  // 地図は作った時点の場所で描く。名前などが変わっても作り直さない
  const emoji = useEffectEvent(() => placeEmoji(place));

  useEffect(() => {
    if (!webglAvailable()) return;
    let cancelled = false;
    let map: MlMap | undefined;
    // シートが上がりきってから作る（アニメーションを重くしない）
    const timer = window.setTimeout(() => {
      createMap({ container: box.current!, center: [place.lon, place.lat], zoom: 15, interactive: false })
        .then(async (m) => {
          const lib = await loadMapLibre();
          if (cancelled) return m.remove();
          map = m;
          const el = document.createElement("span");
          el.className = "pin";
          const face = document.createElement("span");
          face.className = "pin-face";
          face.textContent = emoji();
          el.append(face);
          new lib.Marker({ element: el, anchor: "center" }).setLngLat([place.lon, place.lat]).addTo(m);
        })
        .catch(() => !cancelled && setFailed(true));
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      map?.remove();
    };
  }, [place.id, place.lat, place.lon]);

  if (failed) return null;
  return <div ref={box} className="minimap" role="img" aria-label={t.detail.mapOf(place.name)} />;
}
