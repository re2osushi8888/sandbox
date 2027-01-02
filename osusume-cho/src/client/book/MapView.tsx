import type { LngLatBoundsLike, Map as MlMap, Marker } from "maplibre-gl";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { t } from "../i18n";
import type { AnyPlace, Bounds } from "../lib/filter";
import { useLatest } from "../lib/latest";
import { whenIdle } from "../lib/later";
import { createMap, loadMapLibre, TOKYO, webglAvailable } from "../lib/maplibre";

/** ピンの見た目。色だけに頼らず、形と中の印で分ける */
export type PinKind = "went" | "want" | { initial: string } | { number: number; want?: boolean };

interface Props {
  places: AnyPlace[];
  /** この顔ぶれが変わったときだけ、全部が入るように地図を動かす */
  fitPlaces: AnyPlace[];
  kindOf: (p: AnyPlace) => PinKind;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** 指で地図を動かしたときの、見えている範囲。アプリが地図を動かし直したら null */
  onPanned?: (bounds: Bounds | null) => void;
  /** 上の検索欄と下の一覧に隠れている幅 */
  insets: () => { top: number; bottom: number };
  /** 地図が使えないとき、一覧を広げる */
  onFallback: () => void;
}

type Located = AnyPlace & { lat: number; lon: number };
const hasPoint = (p: AnyPlace): p is Located => p.lat !== null && p.lon !== null;

const CLUSTER_PX = 38;
/** 最初の画面に見える写真の数 */
const FIRST_PHOTOS = 3;

const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const BOOKMARK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4Z"/></svg>';

interface Group {
  key: string;
  members: Located[];
  x: number;
  y: number;
}

/** 画面上で近いものを1つにまとめる（100件程度なので素朴な方法で足りる） */
function group(points: Located[], project: (p: Located) => { x: number; y: number }, keepApart: string | null, apart: boolean): Group[] {
  const groups: Group[] = [];
  for (const p of points) {
    const { x, y } = project(p);
    const near = !apart && p.id !== keepApart ? groups.find((g) => g.key !== `p:${keepApart}` && Math.hypot(g.x - x, g.y - y) < CLUSTER_PX) : undefined;
    if (near) {
      near.members.push(p);
      near.x = (near.x * (near.members.length - 1) + x) / near.members.length;
      near.y = (near.y * (near.members.length - 1) + y) / near.members.length;
    } else groups.push({ key: `p:${p.id}`, members: [p], x, y });
  }
  for (const g of groups) if (g.members.length > 1) g.key = `c:${g.members.map((m) => m.id).sort().join(",")}`;
  return groups;
}

function markerButton(className: string, label: string, onTap: () => void): { el: HTMLElement; face: HTMLElement } {
  const el = document.createElement("button");
  el.type = "button";
  el.className = `pin ${className}`;
  el.setAttribute("aria-label", label);
  const face = document.createElement("span");
  face.className = "pin-face";
  el.append(face);
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    onTap();
  });
  return { el, face };
}

function pinElement(place: Located, kind: PinKind, onTap: () => void): HTMLElement {
  if (kind === "went" || kind === "want") {
    const { el, face } = markerButton(`pin-${kind}`, t.mapView.pin(place.name, kind === "went" ? t.went : t.want), onTap);
    face.innerHTML = kind === "went" ? CHECK : BOOKMARK;
    return el;
  }
  if (!("number" in kind)) {
    const { el, face } = markerButton("pin-friend", place.name, onTap);
    face.textContent = kind.initial;
    return el;
  }
  const label = t.mapView.numbered(kind.number, place.name);
  const { el, face } = markerButton(kind.want ? "pin-num pin-num-want" : "pin-num", kind.want ? t.mapView.pin(label, t.want) : label, onTap);
  face.textContent = String(kind.number);
  // まだ行っていない場所は、色だけに頼らず、しおりの印と言葉を付ける
  if (kind.want) el.insertAdjacentHTML("beforeend", `<span class="pin-mark">${BOOKMARK}</span><span class="pin-word" aria-hidden="true">${t.want}</span>`);
  return el;
}

/** 地図を作れない端末（WebGL なし）は、作ろうとせずに最初から失敗とする */
const startState = () => (webglAvailable() ? "loading" : "failed");

export function MapView({ places, fitPlaces, kindOf, selectedId, onSelect, onPanned, insets, onFallback }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const markers = useRef(new Map<string, { marker: Marker; el: HTMLElement }>());
  const [state, setState] = useState<"loading" | "ready" | "failed">(startState);
  const [attempt, setAttempt] = useState(0);
  const located = useMemo(() => places.filter(hasPoint), [places]);
  const fitted = useMemo(() => fitPlaces.filter(hasPoint), [fitPlaces]);
  const latest = useLatest({ located, fitted, selectedId, onSelect, onPanned, kindOf, insets });

  // 地図の準備。一覧と最初の写真を描き終えてから、地図の部品を読み始める
  useEffect(() => {
    if (!webglAvailable()) return;
    const pins = markers.current;
    let cancelled = false;
    let map: MlMap | undefined;
    let timeout = 0;
    const start = () => {
      createMap({ container: box.current!, center: TOKYO, zoom: 10, pitchWithRotate: false, dragRotate: false, touchPitch: false })
        .then((m) => {
          if (cancelled) return m.remove();
          map = m;
          mapRef.current = m;
          m.touchZoomRotate.disableRotation();
          m.on("load", () => {
            clearTimeout(timeout);
            setState("ready");
          });
          m.on("error", () => {
            // スタイルそのものが読めないときだけ失敗扱いにする（タイル1枚の失敗では止めない）
            if (!m.isStyleLoaded() && !m.loaded() && !m.getStyle()?.layers?.length) setState("failed");
          });
          m.on("click", () => latest.current.onSelect(null));
          timeout = window.setTimeout(() => !m.isStyleLoaded() && setState("failed"), 25_000);
        })
        .catch(() => !cancelled && setState("failed"));
    };
    const stopWaiting = afterFirstPhotos(() => void start());
    return () => {
      cancelled = true;
      stopWaiting();
      clearTimeout(timeout);
      for (const { marker } of pins.values()) marker.remove();
      pins.clear();
      mapRef.current = null;
      map?.remove();
    };
  }, [attempt, latest]);

  const renderMarkers = useCallback(async () => {
    const map = mapRef.current;
    if (!map) return;
    const lib = await loadMapLibre();
    const { located, selectedId, kindOf } = latest.current;
    const numbered = located[0] !== undefined && typeof kindOf(located[0]) === "object" && "number" in (kindOf(located[0]) as object);
    // 番号が件数に見えないよう、番号のピンはまとめない
    const groups = group(located, (p) => map.project([p.lon, p.lat]), selectedId, numbered || map.getZoom() >= 16.5);
    const alive = new Set<string>();
    for (const g of groups) {
      const first = g.members[0]!;
      // 状態や番号が変わったピンは、作り直す
      const key = g.members.length === 1 ? `${g.key}:${JSON.stringify(kindOf(first))}` : g.key;
      alive.add(key);
      let entry = markers.current.get(key);
      if (!entry) {
        let el: HTMLElement;
        if (g.members.length === 1) el = pinElement(first, kindOf(first), () => latest.current.onSelect(first.id));
        else {
          const cluster = markerButton("pin-cluster", t.mapView.cluster(g.members.length), () => {
            const b = boundsOf(g.members);
            if (b) map.fitBounds(b, { padding: padded(latest.current.insets()), maxZoom: 17.5, duration: 450 });
          });
          cluster.face.textContent = String(g.members.length);
          el = cluster.el;
        }
        const center: [number, number] = g.members.length === 1 ? [first.lon, first.lat] : [avg(g.members.map((m) => m.lon)), avg(g.members.map((m) => m.lat))];
        entry = { marker: new lib.Marker({ element: el, anchor: "center" }).setLngLat(center).addTo(map), el };
        markers.current.set(key, entry);
      }
      const selected = g.members.length === 1 && first.id === selectedId;
      entry.el.classList.toggle("is-selected", selected);
      if (selected) entry.el.setAttribute("aria-current", "true");
      else entry.el.removeAttribute("aria-current");
      entry.el.style.zIndex = selected ? "3" : "1";
    }
    for (const [key, { marker }] of markers.current) {
      if (!alive.has(key)) {
        marker.remove();
        markers.current.delete(key);
      }
    }
  }, [latest]);

  /** 選んだ場所を、検索欄と一覧の間の真ん中へ */
  const center = useCallback(
    (duration: number) => {
      const map = mapRef.current;
      const p = latest.current.located.find((x) => x.id === latest.current.selectedId);
      if (!map || !p) return false;
      const { top, bottom } = latest.current.insets();
      map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 14), offset: [0, (top - bottom) / 2], duration });
      return true;
    },
    [latest],
  );

  const fitKey = fitted.map((p) => p.id).join(",");
  const firstFit = useRef(true);
  // 結果の顔ぶれが変わったときだけ動かす。高さや選択が変わっただけでは動かさない
  const refit = useEffectEvent(() => {
    const map = mapRef.current;
    if (state !== "ready" || !map) return;
    if (!(firstFit.current && center(0))) {
      const b = boundsOf(fitted);
      if (b) map.fitBounds(b, { padding: padded(insets()), maxZoom: 15, duration: firstFit.current ? 0 : 500 });
      onPanned?.(null);
    }
    firstFit.current = false;
  });
  useEffect(() => {
    refit();
  }, [state, fitKey]);

  const pinsKey = located.map((p) => `${p.id}:${JSON.stringify(kindOf(p))}`).join(",");
  useEffect(() => {
    if (state === "ready") void renderMarkers();
  }, [state, pinsKey, selectedId, renderMarkers]);

  useEffect(() => {
    const map = mapRef.current;
    if (state !== "ready" || !map) return;
    const update = (e: { originalEvent?: unknown }) => {
      void renderMarkers();
      const { onPanned, insets } = latest.current;
      if (!e.originalEvent || !onPanned) return;
      const { top, bottom } = insets();
      const el = map.getContainer();
      const nw = map.unproject([0, top]);
      const se = map.unproject([el.clientWidth, el.clientHeight - bottom]);
      onPanned([nw.lng, se.lat, se.lng, nw.lat]);
    };
    map.on("moveend", update);
    return () => void map.off("moveend", update);
  }, [state, renderMarkers, latest]);

  // 選んだ場所が変わったときだけ寄る
  useEffect(() => {
    if (state === "ready" && selectedId) center(380);
  }, [selectedId, state, center]);

  return (
    <div className="mapview">
      <div ref={box} className="map-canvas" />
      {state === "loading" && <div className="map-loading" aria-hidden="true" />}
      {state === "failed" && (
        <div className="map-failed" role="alert">
          <h2 className="empty-title">{t.mapView.failedTitle}</h2>
          <p className="empty-body">{t.mapView.failedBody}</p>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setState(startState());
                setAttempt((n) => n + 1);
              }}
            >
              {t.tryAgain}
            </button>
            <button type="button" className="btn btn-soft" onClick={onFallback}>
              {t.mapView.showList}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 一覧の最初の写真が出て、手が空いたら呼ぶ。写真が遅くても、長くは待たない。返り値で取り消せる */
function afterFirstPhotos(run: () => void): () => void {
  let cancel = () => {};
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    clearTimeout(limit);
    cancel = whenIdle(run, 300);
  };
  const limit = window.setTimeout(go, 1200);
  const photos = [...document.querySelectorAll<HTMLImageElement>(".msheet-list img")].slice(0, FIRST_PHOTOS);
  // 描画を1回挟んでから数える
  const frame = requestAnimationFrame(() => void Promise.allSettled(photos.map((img) => img.decode())).then(go));
  return () => {
    done = true;
    clearTimeout(limit);
    cancelAnimationFrame(frame);
    cancel();
  };
}

function avg(values: number[]) {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function boundsOf(points: Located[]): LngLatBoundsLike | undefined {
  if (points.length === 0) return undefined;
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of points) {
    w = Math.min(w, p.lon);
    e = Math.max(e, p.lon);
    s = Math.min(s, p.lat);
    n = Math.max(n, p.lat);
  }
  // 1か所だけのときは、少し引いた範囲にする
  if (w === e && s === n) return [[w - 0.004, s - 0.003], [e + 0.004, n + 0.003]];
  return [[w, s], [e, n]];
}

const padded = ({ top, bottom }: { top: number; bottom: number }) => ({ top: top + 28, bottom: bottom + 36, left: 36, right: 36 });
