import type { PhotoUrl } from "../lib/api";
import type { LngLatBoundsLike, Map as MlMap, Marker } from "maplibre-gl";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { type AnyPlace, placeEmoji } from "../lib/filter";
import { useLatest } from "../lib/latest";
import { createMap, loadMapLibre, TOKYO, webglAvailable } from "../lib/maplibre";
import { PlaceThumb } from "./PlaceThumb";

interface Props {
  places: AnyPlace[];
  photoUrl: PhotoUrl;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
  /** 浮いている検索欄の高さ。ここより上にはピンを寄せない */
  topInset: number;
  /** ピンに、絵文字の代わりに places の順番（1, 2, 3…）を出す。番号が件数に見えないよう、まとめない */
  numbered?: boolean;
  /** 地図が使えないとき、一覧へ戻るボタン */
  onFallback: () => void;
}

type Located = AnyPlace & { lat: number; lon: number };
const hasPoint = (p: AnyPlace): p is Located => p.lat !== null && p.lon !== null;

const CLUSTER_PX = 44;
const CARD_AREA = 150;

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

function pinElement(place: Located, number: number | null, onTap: () => void): HTMLElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "pin";
  el.classList.toggle("pin-num", number !== null);
  el.setAttribute("aria-label", number === null ? place.name : `${number}番 ${place.name}`);
  const face = document.createElement("span");
  face.className = "pin-face";
  face.textContent = number === null ? placeEmoji(place) : String(number);
  el.append(face);
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    onTap();
  });
  return el;
}

function clusterElement(count: number, onTap: () => void): HTMLElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "pin pin-cluster";
  el.setAttribute("aria-label", `${count}か所がまとまっています。押すと拡大します`);
  const face = document.createElement("span");
  face.className = "pin-face";
  face.textContent = String(count);
  el.append(face);
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    onTap();
  });
  return el;
}

/** 地図を作れない端末（WebGL なし）は、作ろうとせずに最初から失敗とする */
const startState = () => (webglAvailable() ? "loading" : "failed");

export function MapView({ places, photoUrl, selectedId, onSelect, onOpen, topInset, numbered = false, onFallback }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const markers = useRef(new Map<string, { marker: Marker; el: HTMLElement }>());
  const [state, setState] = useState<"loading" | "ready" | "failed">(startState);
  const [attempt, setAttempt] = useState(0);
  const located = useMemo(() => places.filter(hasPoint), [places]);
  const hidden = places.length - located.length;
  const numbers = useMemo(() => (numbered ? new Map(places.map((p, i) => [p.id, i + 1])) : null), [places, numbered]);
  const latest = useLatest({ located, selectedId, onSelect, numbers, topInset });

  // 地図の準備
  useEffect(() => {
    if (!webglAvailable()) return;
    const pins = markers.current;
    let cancelled = false;
    let map: MlMap | undefined;
    let timeout = 0;
    const bounds = boundsOf(latest.current.located);
    createMap({ container: box.current!, center: TOKYO, zoom: 10, pitchWithRotate: false, dragRotate: false, touchPitch: false, bounds, fitBoundsOptions: fitOptions(latest.current.topInset, false, true) })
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
          if (!m.isStyleLoaded() && !m.loaded()) {
            // スタイルそのものが読めないときだけ失敗扱いにする（タイル1枚の失敗では止めない）
            if (!m.getStyle()?.layers?.length) setState("failed");
          }
        });
        m.on("click", () => latest.current.onSelect(null));
        timeout = window.setTimeout(() => !m.isStyleLoaded() && setState("failed"), 25_000);
      })
      .catch(() => !cancelled && setState("failed"));
    return () => {
      cancelled = true;
      clearTimeout(timeout);
      for (const { marker } of pins.values()) marker.remove();
      pins.clear();
      mapRef.current = null;
      map?.remove();
    };
    // 画面の高さ（topInset）が変わっても作り直さない。作るときの値は latest から読む
  }, [attempt, latest]);

  const renderMarkers = useCallback(async () => {
    const map = mapRef.current;
    if (!map) return;
    const lib = await loadMapLibre();
    const { located, selectedId, numbers } = latest.current;
    const apart = numbers !== null || map.getZoom() >= 16.5;
    const groups = group(located, (p) => map.project([p.lon, p.lat]), selectedId, apart);
    const alive = new Set<string>();
    for (const g of groups) {
      alive.add(g.key);
      const first = g.members[0]!;
      let entry = markers.current.get(g.key);
      if (!entry) {
        const el =
          g.members.length === 1
            ? pinElement(first, numbers?.get(first.id) ?? null, () => latest.current.onSelect(first.id))
            : clusterElement(g.members.length, () => {
                const b = boundsOf(g.members);
                if (b) map.fitBounds(b, { ...fitOptions(topInset, false), maxZoom: 17.5, duration: 450 });
              });
        const center: [number, number] =
          g.members.length === 1 ? [first.lon, first.lat] : [avg(g.members.map((m) => m.lon)), avg(g.members.map((m) => m.lat))];
        entry = { marker: new lib.Marker({ element: el, anchor: "center" }).setLngLat(center).addTo(map), el };
        markers.current.set(g.key, entry);
      }
      const selected = g.members.length === 1 && first.id === selectedId;
      entry.el.classList.toggle("is-selected", selected);
      // 重なったときは、若い番号を上に出す
      entry.el.style.zIndex = selected ? "1000" : String(1 + (numbers ? numbers.size - numbers.get(first.id)! : 0));
    }
    for (const [key, { marker }] of markers.current) {
      if (!alive.has(key)) {
        marker.remove();
        markers.current.delete(key);
      }
    }
  }, [topInset, latest]);

  // 地図ができたら、結果が変わるたびにピンを作り直して全体が入るように動かす
  const resultsKey = located.map((p) => `${numbers?.get(p.id) ?? ""}:${p.id}`).join(",");
  const firstFit = useRef(true);
  // 結果の並びが変わったとき（resultsKey）だけ動かす。選択や高さが変わっただけでは動かさない
  const refit = useEffectEvent(() => {
    const map = mapRef.current;
    if (state !== "ready" || !map) return;
    for (const { marker } of markers.current.values()) marker.remove();
    markers.current.clear();
    void renderMarkers();
    const b = boundsOf(located);
    if (b) map.fitBounds(b, { ...fitOptions(topInset, selectedId !== null), duration: firstFit.current ? 0 : 500 });
    firstFit.current = false;
    if (selectedId && !located.some((p) => p.id === selectedId)) onSelect(null);
  });
  useEffect(() => {
    refit();
  }, [state, resultsKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (state !== "ready" || !map) return;
    const update = () => void renderMarkers();
    map.on("moveend", update);
    return () => void map.off("moveend", update);
  }, [state, renderMarkers]);

  // 選んだ場所へ寄る。下のカードに隠れない位置へ
  // 選んだ場所が変わったときだけ動かす
  const moveToSelected = useEffectEvent(() => {
    const map = mapRef.current;
    if (state !== "ready" || !map) return;
    void renderMarkers();
    const p = located.find((x) => x.id === selectedId);
    if (p) map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 14), padding: { top: topInset, bottom: CARD_AREA, left: 0, right: 0 }, duration: 380 });
    else map.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 0 });
  });
  useEffect(() => {
    moveToSelected();
  }, [selectedId, state]);

  const open = state === "ready" && selectedId !== null && located.some((p) => p.id === selectedId);

  return (
    <div className="mapview" style={{ "--cards-h": open ? `${CARD_AREA - 12}px` : "0px" } as React.CSSProperties}>
      <div ref={box} className="map-canvas" />
      {state === "loading" && <div className="map-loading" aria-hidden="true" />}
      {state === "failed" && (
        <div className="map-failed" role="alert">
          <div className="empty-emoji" aria-hidden="true">
            🗺️
          </div>
          <h2 className="empty-title">地図を表示できませんでした</h2>
          <p className="empty-body">通信の状態か、この端末の地図機能の問題かもしれません。一覧はそのまま使えます。</p>
          <div className="btn-row">
            <button type="button" className="btn btn-primary" onClick={() => {
                setState(startState());
                setAttempt((n) => n + 1);
              }}>
              もう一度試す
            </button>
            <button type="button" className="btn btn-soft" onClick={onFallback}>
              一覧で見る
            </button>
          </div>
        </div>
      )}
      {state === "ready" && located.length === 0 && (
        <div className="map-note map-note-center">{places.length === 0 ? (numbered ? "まだ場所が入っていません" : "条件に合う場所がありません") : "この条件の場所には、地図に出せる位置がありません"}</div>
      )}
      {state === "ready" && hidden > 0 && located.length > 0 && !open && <div className="map-note">位置のない {hidden}か所は地図に出ません</div>}
      <Carousel places={located} numbers={numbers} photoUrl={photoUrl} selectedId={selectedId} open={open} onSelect={onSelect} onOpen={onOpen} />
    </div>
  );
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

function fitOptions(topInset: number, withCards: boolean, initial = false) {
  return { padding: { top: topInset + 24, bottom: withCards ? CARD_AREA + 16 : 48, left: 36, right: 36 }, maxZoom: initial ? 15 : 16 };
}

function Carousel({
  places,
  numbers,
  photoUrl,
  selectedId,
  open,
  onSelect,
  onOpen,
}: {
  places: Located[];
  numbers: Map<string, number> | null;
  photoUrl: PhotoUrl;
  selectedId: string | null;
  open: boolean;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const settle = useRef(0);
  const quietUntil = useRef(0);
  const index = places.findIndex((p) => p.id === selectedId);

  const scrollToIndex = useCallback((i: number, smooth: boolean) => {
    const el = scroller.current;
    const card = el?.children[i] as HTMLElement | undefined;
    if (!el || !card) return;
    quietUntil.current = Date.now() + 700;
    el.scrollTo({ left: card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2, behavior: smooth ? "smooth" : "instant" });
  }, []);

  // ピンを押したときは、そのカードまで送る
  const wasOpen = useRef(false);
  useEffect(() => {
    if (index < 0) return;
    scrollToIndex(index, wasOpen.current);
    wasOpen.current = true;
  }, [index, scrollToIndex]);
  useEffect(() => {
    if (!open) wasOpen.current = false;
  }, [open]);

  // 指で送ったら、止まった位置のカードを選ぶ（地図が追いかける）
  const onScroll = () => {
    clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const el = scroller.current;
      if (!el || Date.now() < quietUntil.current) return;
      const mid = el.scrollLeft + el.clientWidth / 2;
      let best = 0;
      let bestDist = Infinity;
      Array.from(el.children).forEach((c, i) => {
        const card = c as HTMLElement;
        const d = Math.abs(card.offsetLeft + card.offsetWidth / 2 - mid);
        if (d < bestDist) [best, bestDist] = [i, d];
      });
      const target = places[best];
      if (target && target.id !== selectedId) onSelect(target.id);
    }, 90);
  };
  useEffect(() => () => clearTimeout(settle.current), []);

  return (
    <div className={`cards ${open ? "is-open" : ""}`} inert={!open} aria-label="地図の場所カード">
      <div ref={scroller} className="cards-scroll" onScroll={onScroll} data-no-swipe>
        {places.map((p) => (
          <button key={p.id} type="button" className="mcard" onClick={() => onOpen(p.id)} aria-current={p.id === selectedId}>
            <PlaceThumb place={p} photoUrl={photoUrl} className="mcard-thumb" />
            <span className="mcard-text">
              <span className="mcard-name">
                {numbers && `${numbers.get(p.id)}. `}
                {p.name}
              </span>
              {p.note && <span className="mcard-note">{p.note}</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
