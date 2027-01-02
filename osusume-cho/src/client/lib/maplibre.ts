import type { ExpressionSpecification, Map as MlMap, MapOptions } from "maplibre-gl";

import { currentLang, type Lang } from "../i18n";

// 地図は写真の画面より後で読む。最初の表示を軽くするため

export const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
export const TOKYO: [number, number] = [139.7671, 35.6812];

type MapLibre = typeof import("maplibre-gl");
let loading: Promise<MapLibre> | null = null;

export function loadMapLibre(): Promise<MapLibre> {
  loading ??= Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css"), import("maplibre-gl/dist/maplibre-gl-worker.mjs?url")]).then(([m, , worker]) => {
    // Vite が依存を事前にまとめると、ライブラリが自分の隣にあるはずのワーカーを見つけられない。URL を明示する
    m.setWorkerUrl(new URL(worker.default, location.href).href);
    return m;
  });
  loading.catch(() => (loading = null));
  return loading;
}

export function webglAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

const NAMES: Record<Lang, ExpressionSpecification> = {
  ja: ["coalesce", ["get", "name:ja"], ["get", "name"]],
  en: ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]],
};

/** 地名を画面の言語にする。name を使っているラベルだけ置き換える（道路番号などはそのまま） */
function localLabels(map: MlMap) {
  for (const layer of map.getStyle().layers) {
    if (layer.type !== "symbol") continue;
    const field = (layer.layout as Record<string, unknown> | undefined)?.["text-field"];
    if (field !== undefined && JSON.stringify(field).includes("name")) {
      map.setLayoutProperty(layer.id, "text-field", NAMES[currentLang()]);
    }
  }
}

export async function createMap(options: Omit<MapOptions, "style" | "attributionControl">): Promise<MlMap> {
  const lib = await loadMapLibre();
  const map = new lib.Map({
    ...options,
    style: STYLE_URL,
    // 出典は常に見える形で出す（折りたたまない）
    attributionControl: { compact: false },
    fadeDuration: 150,
    localIdeographFontFamily: "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif",
  });
  map.once("style.load", () => localLabels(map));
  return map;
}
