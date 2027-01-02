import type { Map as MlMap } from "maplibre-gl";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { PlaceCandidate } from "../../shared/types";
import { metersBetween } from "../../shared/region";
import { t } from "../i18n";
import { ownerApi } from "../lib/api";
import { createMap, TOKYO, webglAvailable } from "../lib/maplibre";
import { Spinner } from "../ui/parts";
import { PlaceSearch } from "../ui/PlaceSearch";

/** 検索で選んだ場所から、ピンをこれより遠くへ動かしたら、別の場所とみなす（駅で近くまで移動しただけ、など） */
const SAME_PLACE_M = 300;

/** 駅や住所で近くまで移動し、地図を動かして、画面中央の固定のピンに合わせる */
export function PinStep({ initial, center, zoom, onDone, onSkip }: { initial: PlaceCandidate | null; center: [number, number] | null; zoom: number; onDone: (spot: { lat: number; lon: number; address: string | null }, found: PlaceCandidate | null) => void; onSkip: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">(() => (webglAvailable() ? "loading" : "failed"));

  const [locating, setLocating] = useState(false);

  // 選んだら検索欄を作り直して、結果の一覧を閉じる（地図が見えるように）
  const [picked, setPicked] = useState<{ place: PlaceCandidate | null; count: number }>({ place: initial, count: 0 });

  // 中心とズームは、地図を作る最初の1回だけ使う
  const start = useEffectEvent(() => ({ center: center ?? TOKYO, zoom }));
  useEffect(() => {
    if (!webglAvailable()) return;
    let cancelled = false;
    let map: MlMap | undefined;
    createMap({ container: box.current!, ...start(), pitchWithRotate: false, dragRotate: false })
      .then((m) => {
        if (cancelled) return m.remove();
        map = m;
        mapRef.current = m;
        m.touchZoomRotate.disableRotation();
        m.once("load", () => setState("ready"));
      })
      .catch(() => !cancelled && setState("failed"));
    return () => {
      cancelled = true;
      mapRef.current = null;
      map?.remove();
    };
  }, []);

  if (state === "failed") {
    return (
      <div className="map-failed map-failed-static" role="alert">
        <div className="empty-emoji" aria-hidden="true">
          🗺️
        </div>
        <h2 className="empty-title">{t.mapView.failedTitle}</h2>
        <p className="empty-body">{t.pin.skipBody}</p>
        <button type="button" className="btn btn-primary" onClick={onSkip}>
          {t.pin.skip}
        </button>
      </div>
    );
  }

  return (
    <div className="pinstep">
      <div ref={box} className="map-canvas" />
      <div className="centerpin" aria-hidden="true">
        <span className="centerpin-head">📍</span>
        <span className="centerpin-dot" />
      </div>
      <p className="pinstep-hint">{picked.place?.approximate ? t.pin.approximate : t.pin.hint}</p>
      <div className="pinstep-search">
        <PlaceSearch
          key={picked.count}
          search={ownerApi.search}
          initialQuery={picked.place?.name}
          placeholder={t.pin.placeholder}
          onPick={(c) => {
            mapRef.current?.jumpTo({ center: [c.lon, c.lat], zoom: 16 });
            setPicked((p) => ({ place: c, count: p.count + 1 }));
          }}
        />
      </div>
      <div className="pinstep-bar">
        <button
          type="button"
          className="btn btn-primary btn-block btn-lg"
          disabled={state !== "ready" || locating}
          onClick={async () => {
            const c = mapRef.current?.getCenter();
            if (!c) return;
            // おおよその位置は、もともと合わせ直す前提なので、遠くへ動かしても同じ場所とみなす
            const near = picked.place !== null && (picked.place.approximate || metersBetween({ lat: c.lat, lon: c.lng }, picked.place) <= SAME_PLACE_M);
            const found = near ? picked.place : null;
            const [lat, lon] = [Math.round(c.lat * 1e6) / 1e6, Math.round(c.lng * 1e6) / 1e6];
            // 県とエリアは住所から決まるので、ピンだけのときは住所を調べる。調べられなくても先へ進む
            setLocating(true);
            const address = found?.address ?? (await ownerApi.locate(lat, lon).catch(() => null));
            if (mapRef.current) onDone({ lat, lon, address }, found);
          }}
        >
          {locating && <Spinner />}
          {locating ? t.pin.locating : t.pin.done}
        </button>
      </div>
    </div>
  );
}
