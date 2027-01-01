// サンプル写真を作る。HTML/SVG の風景を Chrome（ヘッドレス）で撮り、sips で JPEG にする。
// 結果は seed/photos/ に置いてコミットするので、seed 自体には Chrome は要らない。
// 使い方: node seed/make-photos.mjs [名前の一部]   （画像を作り直したいときだけ実行する）
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const outDir = path.join(import.meta.dirname, "photos");
const MAX_BYTES = 280 * 1024;

// ---- 乱数（毎回同じ絵になるように種を固定する） ----
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- 部品 ----
const f = (n) => Math.round(n * 10) / 10;
const grad = (id, [x1, y1, x2, y2], stops) =>
  `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops
    .map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`)
    .join("")}</linearGradient>`;
const radial = (id, stops) =>
  `<radialGradient id="${id}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join("")}</radialGradient>`;
const blur = (n, body) => `<g filter="url(#b${n})">${body}</g>`;

function bokeh(R, W, H, n, palette, [rmin, rmax], opacity = 0.55, area = [0, 0, 1, 1]) {
  let out = "";
  for (let i = 0; i < n; i++) {
    const r = rmin + (rmax - rmin) * R() ** 1.6;
    const x = W * (area[0] + (area[2] - area[0]) * R());
    const y = H * (area[1] + (area[3] - area[1]) * R());
    const c = palette[Math.floor(R() * palette.length)];
    out += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${c}" fill-opacity="${f(opacity * (0.5 + R() * 0.7))}" stroke="${c}" stroke-opacity="${f(opacity * 0.5)}" stroke-width="2"/>`;
  }
  return blur(4, out);
}

function buildings(R, W, baseY, [hmin, hmax], color, { windows = null, wmin = 30, wmax = 90, opacity = 1 } = {}) {
  let x = -20;
  let out = "";
  while (x < W + 20) {
    const w = wmin + (wmax - wmin) * R();
    const h = hmin + (hmax - hmin) * R() ** 1.3;
    out += `<rect x="${f(x)}" y="${f(baseY - h)}" width="${f(w + 1)}" height="${f(h + 40)}" fill="${color}" fill-opacity="${opacity}"/>`;
    if (windows) {
      for (let wy = baseY - h + 14; wy < baseY - 10; wy += 16) {
        for (let wx = x + 8; wx < x + w - 10; wx += 13) {
          if (R() < windows.prob) out += `<rect x="${f(wx)}" y="${f(wy)}" width="6" height="8" fill="${windows.color}" fill-opacity="${f(0.5 + R() * 0.5)}"/>`;
        }
      }
    }
    x += w + R() * 6;
  }
  return out;
}

function tokyoTower(cx, baseY, h, color, glow) {
  const w = h * 0.4;
  const y = (t) => f(baseY - h * t);
  const legs = `M${f(cx - w / 2)} ${y(0)} L${f(cx - w * 0.17)} ${y(0.46)} L${f(cx - w * 0.1)} ${y(0.62)} L${f(cx - w * 0.05)} ${y(0.8)} L${f(cx)} ${y(1)} L${f(cx + w * 0.05)} ${y(0.8)} L${f(cx + w * 0.1)} ${y(0.62)} L${f(cx + w * 0.17)} ${y(0.46)} L${f(cx + w / 2)} ${y(0)}`;
  let braces = "";
  for (let i = 0; i < 9; i++) {
    const t0 = (i / 9) * 0.46;
    const t1 = ((i + 1) / 9) * 0.46;
    const half = (t) => (w / 2) * (1 - t / 0.46) + w * 0.17 * (t / 0.46);
    braces += `M${f(cx - half(t0))} ${y(t0)} L${f(cx + half(t1))} ${y(t1)} M${f(cx + half(t0))} ${y(t0)} L${f(cx - half(t1))} ${y(t1)}`;
  }
  const body = `
    <path d="${legs}" fill="none" stroke="${color}" stroke-width="${f(h * 0.012)}" stroke-linejoin="round"/>
    <path d="${braces}" fill="none" stroke="${color}" stroke-width="${f(h * 0.006)}"/>
    <rect x="${f(cx - w * 0.3)}" y="${y(0.47)}" width="${f(w * 0.6)}" height="${f(h * 0.035)}" fill="${color}"/>
    <rect x="${f(cx - w * 0.15)}" y="${y(0.68)}" width="${f(w * 0.3)}" height="${f(h * 0.022)}" fill="${color}"/>
    <path d="M${f(cx - w * 0.1)} ${y(0.62)} L${f(cx - w * 0.04)} ${y(0.8)} M${f(cx + w * 0.1)} ${y(0.62)} L${f(cx + w * 0.04)} ${y(0.8)}" stroke="${color}" stroke-width="${f(h * 0.01)}"/>`;
  return (glow ? blur(16, `<g opacity=".7">${body}</g>`) : "") + `<g>${body}</g>`;
}

function skytree(cx, baseY, h, color, glow) {
  const y = (t) => f(baseY - h * t);
  const w = h * 0.1;
  const body = `
    <path d="M${f(cx - w)} ${y(0)} L${f(cx - w * 0.14)} ${y(0.5)} L${f(cx - w * 0.1)} ${y(0.74)} L${f(cx)} ${y(1)} L${f(cx + w * 0.1)} ${y(0.74)} L${f(cx + w * 0.14)} ${y(0.5)} L${f(cx + w)} ${y(0)} Z" fill="${color}"/>
    <ellipse cx="${cx}" cy="${y(0.58)}" rx="${f(w * 0.55)}" ry="${f(h * 0.017)}" fill="${color}"/>
    <ellipse cx="${cx}" cy="${y(0.68)}" rx="${f(w * 0.38)}" ry="${f(h * 0.012)}" fill="${color}"/>`;
  return (glow ? blur(16, `<g opacity=".8">${body}</g>`) : "") + body;
}

function cloudStreaks(R, W, H, y0, y1, color, n = 6, opacity = 0.45) {
  let out = "";
  for (let i = 0; i < n; i++) {
    const y = H * (y0 + (y1 - y0) * R());
    out += `<ellipse cx="${f(W * R())}" cy="${f(y)}" rx="${f(W * (0.12 + R() * 0.25))}" ry="${f(H * (0.008 + R() * 0.02))}" fill="${color}" fill-opacity="${opacity}"/>`;
  }
  return blur(16, out);
}

function tree(R, x, y, r, [dark, mid, light]) {
  let out = `<rect x="${f(x - r * 0.06)}" y="${f(y - r * 0.2)}" width="${f(r * 0.12)}" height="${f(r * 0.9)}" fill="#3a2a20"/>`;
  for (let i = 0; i < 9; i++) {
    const a = R() * Math.PI * 2;
    const d = r * 0.55 * R();
    out += `<circle cx="${f(x + Math.cos(a) * d)}" cy="${f(y - r * 0.5 + Math.sin(a) * d * 0.8)}" r="${f(r * (0.35 + R() * 0.3))}" fill="${[dark, mid, light][Math.floor(R() * 3)]}"/>`;
  }
  return out;
}

// ---- 風景 ----
const scenes = {
  // 夕焼けの街並み。tower: "tokyo" | "sky" | null
  skyline({ W, H, R, tower = null, hot = false }) {
    const hy = H * 0.7;
    const defs =
      grad("sky", [0, 0, 0, 1], hot ? [[0, "#3b2a6b"], [0.3, "#b0436e"], [0.58, "#ff8a4c"], [0.8, "#ffc36a"], [1, "#ffe6a8"]] : [[0, "#2c3e7a"], [0.35, "#8f5f9a"], [0.62, "#f2907a"], [0.85, "#ffc98a"], [1, "#fde7b5"]]) +
      radial("sun", [[0, "#fff6d0"], [0.25, "#ffd98a", 0.9], [1, "#ff9a5a", 0]]) +
      grad("haze", [0, 0, 0, 1], [[0, "#ffb88a", 0], [1, "#ffb88a", 0.55]]);
    const sx = W * 0.64;
    return {
      defs,
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      <circle cx="${sx}" cy="${hy - H * 0.05}" r="${W * 0.28}" fill="url(#sun)"/>
      <circle cx="${sx}" cy="${hy - H * 0.05}" r="${W * 0.03}" fill="#fff4c8"/>
      ${cloudStreaks(R, W, H, 0.25, 0.65, "#ffb7a0")}
      ${blur(2, buildings(R, W, hy, [H * 0.04, H * 0.2], "#8d5d86", { opacity: 0.75, wmin: 24, wmax: 60 }))}
      <rect y="${hy - H * 0.06}" width="${W}" height="${H * 0.1}" fill="url(#haze)"/>
      ${tower === "tokyo" ? tokyoTower(W * 0.34, hy, H * 0.62, "#3a2140") : ""}
      ${tower === "sky" ? skytree(W * 0.3, hy, H * 0.78, "#3a2140") : ""}
      ${buildings(R, W, hy + H * 0.03, [H * 0.03, H * 0.14], "#2d2038", { windows: { prob: 0.2, color: "#ffd27a" } })}
      <rect y="${hy + H * 0.03}" width="${W}" height="${H}" fill="#241a30"/>`,
    };
  },

  // 夜景。ボケの灯りと光るタワー
  night({ W, H, R, tower = null }) {
    const hy = H * 0.72;
    return {
      defs: grad("sky", [0, 0, 0, 1], [[0, "#070b20"], [0.55, "#1a2352"], [0.85, "#4a3a72"], [1, "#9a5a7a"]]),
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      ${bokeh(R, W, H, 14, ["#9fb4ff", "#ffffff"], [1, 3], 0.9, [0, 0, 1, 0.5])}
      ${blur(2, buildings(R, W, hy, [H * 0.05, H * 0.28], "#10142e", { windows: { prob: 0.45, color: "#ffe2a0" }, wmin: 40, wmax: 110 }))}
      ${tower === "tokyo" ? tokyoTower(W * 0.5, hy + 6, H * 0.74, "#ff7a2a", true) : ""}
      ${tower === "sky" ? skytree(W * 0.5, hy + 6, H * 0.85, "#7fc8ff", true) : ""}
      <rect y="${hy}" width="${W}" height="${H}" fill="#0a0d20"/>
      ${bokeh(R, W, H, tower ? 70 : 90, ["#ffb347", "#ff6b6b", "#ffe28a", "#7fd1ff", "#ffffff"], [8, 34], 0.7, [0, 0.62, 1, 1])}
      ${bokeh(R, W, H, 25, ["#ffb347", "#ffe28a"], [16, 46], 0.4, [0, 0.55, 1, 1])}`,
    };
  },

  // 提灯（雷門のような赤い大きな提灯）
  lantern({ W, H, R }) {
    const cx = W * 0.5;
    const top = H * 0.2;
    let ribs = "";
    for (let i = -5; i <= 5; i++) ribs += `<path d="M${f(cx + i * 22)} ${f(top + 70)} Q${f(cx + i * 30)} ${f(top + 340)} ${f(cx + i * 22)} ${f(top + 610)}" stroke="#7a0d0d" stroke-opacity=".55" stroke-width="3" fill="none"/>`;
    return {
      defs:
        grad("bg", [0, 0, 0, 1], [[0, "#51606e"], [0.5, "#a38c78"], [1, "#4d3a2c"]]) +
        grad("red", [0, 0, 1, 0], [[0, "#8f1010"], [0.35, "#e5322b"], [0.55, "#ff5a3d"], [1, "#8f1010"]]) +
        grad("wood", [0, 0, 0, 1], [[0, "#1d120e"], [1, "#3b2418"]]),
      body: `<rect width="${W}" height="${H}" fill="url(#bg)"/>
      ${bokeh(R, W, H, 70, ["#ffcf7a", "#ff8a5c", "#ffffff", "#ffe9b0"], [10, 50], 0.5, [0, 0.3, 1, 0.9])}
      ${blur(8, buildings(R, W, H * 0.8, [H * 0.1, H * 0.3], "#3a2c28", { opacity: 0.8, wmin: 70, wmax: 160 }))}
      <polygon points="0,0 ${W},0 ${W},${top - 30} ${W * 0.9},${top + 30} ${W * 0.1},${top + 30} 0,${top - 30}" fill="url(#wood)"/>
      <rect x="0" y="${top + 25}" width="${W}" height="14" fill="#6b1d14"/>
      <rect x="${cx - 4}" y="${top + 30}" width="8" height="46" fill="#201210"/>
      <rect x="${cx - 120}" y="${top + 70}" width="240" height="26" rx="8" fill="#1a1210"/>
      <path d="M${cx - 150} ${top + 100} C${cx - 215} ${top + 250} ${cx - 215} ${top + 450} ${cx - 150} ${top + 590} L${cx + 150} ${top + 590} C${cx + 215} ${top + 450} ${cx + 215} ${top + 250} ${cx + 150} ${top + 100} Z" fill="url(#red)"/>
      ${ribs}
      <text x="${cx}" y="${top + 380}" fill="#1a0a08" font-family="Hiragino Mincho ProN, serif" font-size="130" font-weight="700" text-anchor="middle" transform="rotate(0)">雷門</text>
      <rect x="${cx - 150}" y="${top + 585}" width="300" height="30" rx="6" fill="#1a1210"/>
      <path d="M${cx - 40} ${top + 615} L${cx - 90} ${top + 700} M${cx} ${top + 615} L${cx} ${top + 720} M${cx + 40} ${top + 615} L${cx + 90} ${top + 700}" stroke="#d8a95a" stroke-width="5"/>
      <rect y="${H * 0.86}" width="${W}" height="${H}" fill="#2f2924"/>
      ${bokeh(R, W, H, 25, ["#ffcf7a", "#fff0c8"], [10, 28], 0.35, [0, 0.86, 1, 1])}`,
    };
  },

  // 仲見世のような参道。提灯のボケと人影
  street({ W, H, R }) {
    let lamps = "";
    for (let i = 0; i < 14; i++) {
      const x = W * (0.05 + i * 0.07 + R() * 0.02);
      const y = H * (0.2 + R() * 0.12) + Math.abs(i - 7) * 4;
      lamps += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(18 + R() * 12)}" ry="${f(26 + R() * 14)}" fill="#ff5b3b"/><ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(8)}" ry="${f(20)}" fill="#ff9a6a" fill-opacity=".6"/>`;
    }
    let crowd = "";
    for (let i = 0; i < 24; i++) {
      const x = W * R();
      const y = H * (0.66 + R() * 0.2);
      const s = 0.8 + (y / H - 0.6) * 2.2;
      const c = ["#2b2a33", "#3a2c3d", "#22303d", "#4a3a34"][Math.floor(R() * 4)];
      crowd += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(26 * s)}" ry="${f(70 * s)}" fill="${c}"/><circle cx="${f(x)}" cy="${f(y - 80 * s)}" r="${f(15 * s)}" fill="#3a2c28"/>`;
    }
    return {
      defs: grad("sky", [0, 0, 0, 1], [[0, "#cfd9e6"], [0.4, "#f3d9c0"], [1, "#e3b890"]]) + grad("road", [0, 0, 0, 1], [[0, "#6d5c50"], [1, "#2f2823"]]),
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      ${blur(4, `<polygon points="0,${H * 0.1} ${W * 0.38},${H * 0.42} ${W * 0.38},${H * 0.66} 0,${H * 0.9}" fill="#8a4a38"/><polygon points="${W},${H * 0.1} ${W * 0.62},${H * 0.42} ${W * 0.62},${H * 0.66} ${W},${H * 0.9}" fill="#7a4a3c"/>`)}
      <rect x="${W * 0.38}" y="${H * 0.42}" width="${W * 0.24}" height="${H * 0.24}" fill="#e8c9a0"/>
      ${blur(8, buildings(R, W * 0.24, H * 0.62, [H * 0.04, H * 0.14], "#a85c3a", { wmin: 30, wmax: 60 }).replace(/<rect /g, `<rect transform="translate(${W * 0.38} 0)" `))}
      <rect y="${H * 0.66}" width="${W}" height="${H}" fill="url(#road)"/>
      ${bokeh(R, W, H, 40, ["#ffb870", "#ff7b5a", "#ffe4b0"], [10, 40], 0.45, [0, 0.1, 1, 0.55])}
      ${blur(4, lamps)}
      ${blur(8, crowd)}
      ${bokeh(R, W, H, 18, ["#ffd9a0", "#ffffff"], [16, 40], 0.3, [0, 0.7, 1, 1])}`,
    };
  },

  // 五重塔の夜明け
  pagoda({ W, H, R }) {
    const cx = W * 0.62;
    const base = H * 0.78;
    let tiers = "";
    for (let i = 0; i < 5; i++) {
      const w = 190 - i * 24;
      const y = base - 40 - i * 112;
      tiers += `<path d="M${cx - w - 40} ${y} Q${cx - w * 0.4} ${y - 18} ${cx} ${y - 62} Q${cx + w * 0.4} ${y - 18} ${cx + w + 40} ${y} Z" fill="#2c2330"/><rect x="${cx - w * 0.55}" y="${y}" width="${w * 1.1}" height="52" fill="#4a2a2e"/>`;
    }
    return {
      defs: grad("sky", [0, 0, 0, 1], [[0, "#9ab7d6"], [0.45, "#f1c8c0"], [0.75, "#ffd9a6"], [1, "#ffe9c4"]]) + grad("mist", [0, 0, 0, 1], [[0, "#fff", 0], [1, "#fff", 0.6]]),
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      ${cloudStreaks(R, W, H, 0.1, 0.5, "#ffffff", 7, 0.5)}
      ${blur(8, `<rect x="0" y="${base - 90}" width="${W}" height="140" fill="#7a8d86"/>`)}
      ${blur(2, tiers)}
      <rect x="${cx - 6}" y="${base - 650}" width="12" height="70" fill="#2c2330"/>
      <rect y="${base - 70}" width="${W}" height="${H}" fill="#2a2a2a"/>
      ${tree(R, W * 0.12, base - 20, 190, ["#243a30", "#2f4a3a", "#3a5a44"])}${tree(R, W * 0.3, base, 150, ["#243a30", "#2f4a3a", "#3a5a44"])}${tree(R, W * 0.92, base - 10, 200, ["#243a30", "#2f4a3a", "#3a5a44"])}
      <rect y="${base - 130}" width="${W}" height="190" fill="url(#mist)"/>
      <rect y="${base + 10}" width="${W}" height="${H}" fill="#3a3430"/>`,
    };
  },

  // 公園の芝生と木立
  park({ W, H, R, autumn = false }) {
    const hy = H * 0.5;
    const greens = autumn ? ["#7a3a1c", "#b5541f", "#e29a2b"] : ["#2e5a2a", "#4a8a3a", "#7cb85a"];
    let trees = "";
    for (let i = 0; i < 9; i++) trees += tree(R, W * (i / 8 + (R() - 0.5) * 0.08), hy + 20, 110 + R() * 120, greens);
    let stripes = "";
    for (let i = 0; i < 14; i++) stripes += `<polygon points="${W * (i / 14)},${H} ${W * ((i + 1) / 14)},${H} ${W * 0.5 + (i - 6.5) * 22},${hy + 30} ${W * 0.5 + (i - 7.5) * 22},${hy + 30}" fill="${i % 2 ? "#ffffff" : "#000000"}" fill-opacity=".05"/>`;
    return {
      defs: grad("sky", [0, 0, 0, 1], [[0, "#5fa2e0"], [0.6, "#a9d4f2"], [1, "#e6f2fb"]]) + grad("lawn", [0, 0, 0, 1], autumn ? [[0, "#d6b45a"], [1, "#7a5a26"]] : [[0, "#8ac46a"], [1, "#2e6a2c"]]) + radial("sun", [[0, "#fff8d0"], [1, "#fff8d0", 0]]),
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      ${cloudStreaks(R, W, H, 0.05, 0.35, "#ffffff", 7, 0.8)}
      ${blur(4, trees)}
      <rect y="${hy + 24}" width="${W}" height="${H}" fill="url(#lawn)"/>
      ${stripes}
      <circle cx="${W * 0.8}" cy="${H * 0.05}" r="${W * 0.35}" fill="url(#sun)" fill-opacity=".7"/>
      ${bokeh(R, W, H, 20, ["#ffffff", "#fff3b0"], [8, 24], 0.25, [0, 0.55, 1, 1])}`,
    };
  },

  // 縦長の並木道。木漏れ日
  treePath({ W, H, R, autumn = false }) {
    const vx = W * 0.5;
    const vy = H * 0.46;
    const greens = autumn ? ["#7a3a1c", "#c26a22", "#f0b030"] : ["#1f4a2a", "#3a7a3c", "#8cc45a"];
    let trunks = "";
    for (let i = 0; i < 6; i++) {
      for (const side of [-1, 1]) {
        const t = 0.12 + i * 0.17;
        const x = vx + side * (W * 0.12 + t * W * 0.62);
        const w = 12 + t * 80;
        trunks += `<rect x="${f(x - w / 2)}" y="${f(vy - t * H * 0.22)}" width="${f(w)}" height="${f(H * (0.3 + t * 0.7))}" fill="#3a2c22"/>`;
      }
    }
    let rays = "";
    for (let i = 0; i < 6; i++) rays += `<polygon points="${W * (0.1 + i * 0.16)},0 ${W * (0.16 + i * 0.16)},0 ${W * (0.4 + i * 0.05)},${H * 0.85} ${W * (0.3 + i * 0.05)},${H * 0.85}" fill="#fff6c8" fill-opacity="${f(0.08 + R() * 0.1)}"/>`;
    return {
      defs: grad("sky", [0, 0, 0, 1], [[0, "#cfe6f5"], [1, "#fff4d8"]]) + grad("path", [0, 0, 0, 1], [[0, "#d9c7a0"], [1, "#9a8460"]]) + grad("canopy", [0, 0, 0, 1], [[0, greens[0]], [1, greens[1]]]),
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      ${blur(8, `<rect y="${vy - H * 0.2}" width="${W}" height="${H * 0.3}" fill="${greens[2]}" fill-opacity=".85"/>`)}
      <polygon points="${vx - 20},${vy} ${vx + 20},${vy} ${W * 1.1},${H} ${-W * 0.1},${H}" fill="url(#path)"/>
      ${blur(2, trunks)}
      ${blur(8, `<path d="M0 0 H${W} V${H * 0.22} Q${W * 0.5} ${H * 0.34} 0 ${H * 0.22} Z" fill="url(#canopy)"/>`)}
      ${bokeh(R, W, H, 50, [greens[2], "#fff6c8", "#ffffff"], [10, 40], 0.45, [0, 0, 1, 0.5])}
      ${blur(8, rays)}
      ${bokeh(R, W, H, 22, ["#fff6c8", "#ffffff"], [12, 34], 0.3, [0, 0.55, 1, 1])}`,
    };
  },

  // 桜
  cherry({ W, H, R }) {
    const pinks = ["#ffd5e0", "#ffb8cc", "#fff0f4", "#ff9fba", "#ffc6d6"];
    let mass = "";
    for (let i = 0; i < 150; i++) mass += `<circle cx="${f(W * R())}" cy="${f(H * (0.0 + 0.62 * R() ** 0.8))}" r="${f(40 + R() * 70)}" fill="${pinks[Math.floor(R() * 5)]}" fill-opacity="${f(0.55 + R() * 0.4)}"/>`;
    let wood = "";
    let flowers = "";
    for (let b = 0; b < 3; b++) {
      const y0 = H * (0.22 + b * 0.2);
      const amp = 40 + R() * 60;
      const k = 0.004 + R() * 0.004;
      const slope = (R() - 0.3) * 0.25;
      const pts = [];
      for (let x = -20; x <= W + 20; x += 20) pts.push([x, y0 + slope * x + Math.sin(x * k + b) * amp]);
      wood += `<polyline points="${pts.map((p) => p.join(",")).join(" ")}" stroke="#3e2a22" stroke-width="${f(12 + R() * 12)}" fill="none" stroke-linejoin="round"/>`;
      for (const [x, y] of pts) {
        for (let n = 0; n < 5; n++) {
          const cx = x + (R() - 0.5) * 90;
          const cy = y + (R() - 0.5) * 110;
          for (let p = 0; p < 5; p++) {
            const a = (p / 5) * Math.PI * 2;
            flowers += `<circle cx="${f(cx + Math.cos(a) * 8)}" cy="${f(cy + Math.sin(a) * 8)}" r="${f(7 + R() * 4)}" fill="${pinks[Math.floor(R() * 5)]}"/>`;
          }
          flowers += `<circle cx="${f(cx)}" cy="${f(cy)}" r="3" fill="#e08a4a"/>`;
        }
      }
    }
    let near = "";
    for (let i = 0; i < 14; i++) near += `<circle cx="${f(W * R())}" cy="${f(R() < 0.5 ? H * R() * 0.25 : H * (0.75 + R() * 0.25))}" r="${f(40 + R() * 70)}" fill="${pinks[Math.floor(R() * 5)]}" fill-opacity=".8"/>`;
    return {
      defs: grad("sky", [0, 0, 0, 1], [[0, "#5fa8ee"], [1, "#d8ecfa"]]) + grad("ground", [0, 0, 0, 1], [[0, "#c9d89a"], [1, "#6a8a4a"]]),
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      ${cloudStreaks(R, W, H, 0.1, 0.5, "#ffffff", 4, 0.7)}
      ${blur(16, mass)}
      ${blur(2, wood)}
      ${blur(2, flowers)}
      <rect y="${H * 0.88}" width="${W}" height="${H}" fill="url(#ground)"/>
      ${blur(16, near)}
      ${bokeh(R, W, H, 30, ["#ffffff", "#ffd5e0"], [6, 24], 0.5, [0, 0.7, 1, 1])}`,
    };
  },

  // 池に映る紅葉
  pond({ W, H, R }) {
    let leaves = "";
    for (let i = 0; i < 90; i++) {
      leaves += `<ellipse cx="${f(W * R())}" cy="${f(H * (0.58 + 0.4 * R()))}" rx="${f(8 + R() * 18)}" ry="${f(4 + R() * 8)}" fill="${["#c0301c", "#e2641f", "#f0a030", "#9a2418"][Math.floor(R() * 4)]}" transform="rotate(${f(R() * 360)})"/>`;
    }
    return {
      defs:
        grad("sky", [0, 0, 0, 1], [[0, "#9cc4e6"], [1, "#e8f0f0"]]) +
        grad("water", [0, 0, 0, 1], [[0, "#3a5a5a"], [0.5, "#26403f"], [1, "#16282a"]]),
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      ${blur(8, `<rect x="0" y="${H * 0.1}" width="${W}" height="${H * 0.46}" fill="#b4401e" fill-opacity=".9"/>`)}
      ${blur(4, [0, 1, 2, 3, 4, 5, 6].map((i) => tree(R, W * (i / 6), H * 0.58, 160, ["#8a2a14", "#c4561c", "#f0a22c"])).join(""))}
      <rect y="${H * 0.58}" width="${W}" height="${H}" fill="url(#water)"/>
      ${blur(16, `<rect x="0" y="${H * 0.6}" width="${W}" height="${H * 0.2}" fill="#d0561c" fill-opacity=".55"/>`)}
      ${blur(2, leaves)}
      ${bokeh(R, W, H, 18, ["#ffe0a0", "#ffffff"], [8, 22], 0.3, [0, 0.6, 1, 1])}`,
    };
  },

  // 赤レンガの駅舎
  station({ W, H, R }) {
    const hy = H * 0.74;
    let windows = "";
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 24; i++) {
        const x = W * 0.12 + (i * W * 0.76) / 24;
        const y = hy - H * 0.42 + row * H * 0.1;
        windows += `<path d="M${f(x)} ${f(y + 60)} V${f(y + 14)} Q${f(x + 11)} ${f(y - 8)} ${f(x + 22)} ${f(y + 14)} V${f(y + 60)} Z" fill="#2b2a3a"/><rect x="${f(x)}" y="${f(y + 12)}" width="22" height="3" fill="#e8e0d0"/>`;
      }
    }
    return {
      defs: grad("sky", [0, 0, 0, 1], [[0, "#4b8fd8"], [0.6, "#a8c8ee"], [1, "#f6d8c0"]]) + grad("brick", [0, 0, 0, 1], [[0, "#a4513d"], [1, "#7e3a2e"]]) + grad("plaza", [0, 0, 0, 1], [[0, "#8a8a92"], [1, "#4e4e58"]]),
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      ${cloudStreaks(R, W, H, 0.05, 0.3, "#ffffff", 5, 0.7)}
      <rect x="${W * 0.1}" y="${hy - H * 0.45}" width="${W * 0.8}" height="${H * 0.45}" fill="url(#brick)"/>
      ${[0.1, 0.9].map((p) => `<path d="M${W * p - 90} ${hy - H * 0.45} Q${W * p} ${hy - H * 0.72} ${W * p + 90} ${hy - H * 0.45} Z" fill="#5a7a72"/><rect x="${W * p - 90}" y="${hy - H * 0.52}" width="180" height="${H * 0.1}" fill="url(#brick)"/>`).join("")}
      <path d="M${W * 0.5 - 130} ${hy - H * 0.45} Q${W * 0.5} ${hy - H * 0.66} ${W * 0.5 + 130} ${hy - H * 0.45} Z" fill="#5a7a72"/>
      ${[0.15, 0.3, 0.46].map((p) => `<rect x="${W * 0.1}" y="${hy - H * p}" width="${W * 0.8}" height="8" fill="#e9e1d2"/>`).join("")}
      ${windows}
      <rect x="${W * 0.1}" y="${hy - 10}" width="${W * 0.8}" height="14" fill="#d9d0c0"/>
      <rect y="${hy}" width="${W}" height="${H}" fill="url(#plaza)"/>
      ${blur(8, `<rect x="${W * 0.1}" y="${hy + 6}" width="${W * 0.8}" height="${H * 0.12}" fill="#a4513d" fill-opacity=".4"/>`)}
      ${blur(4, tree(R, W * 0.05, hy + 40, 120, ["#1e3a22", "#2e5a30", "#3e7a3a"]) + tree(R, W * 0.96, hy + 50, 140, ["#1e3a22", "#2e5a30", "#3e7a3a"]))}
      ${bokeh(R, W, H, 18, ["#ffe0a0", "#ffffff"], [8, 22], 0.3, [0, 0.8, 1, 1])}`,
    };
  },

  // ドーム内部の夕暮れ。縦長
  hall({ W, H, R }) {
    let arches = "";
    for (let i = 0; i < 6; i++) {
      const r = W * (0.46 - i * 0.07);
      arches += `<path d="M${W / 2 - r} ${H * 0.7} V${H * 0.38} A${r} ${r} 0 0 1 ${W / 2 + r} ${H * 0.38} V${H * 0.7}" fill="none" stroke="#f2d9a8" stroke-opacity="${f(0.7 - i * 0.08)}" stroke-width="${f(18 - i * 2)}"/>`;
    }
    let people = "";
    for (let i = 0; i < 9; i++) {
      const x = W * (0.15 + R() * 0.7);
      const y = H * (0.72 + R() * 0.2);
      const s = 0.7 + (y / H - 0.72) * 4;
      people += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(20 * s)}" ry="${f(56 * s)}" fill="#1b1722"/><circle cx="${f(x)}" cy="${f(y - 64 * s)}" r="${f(13 * s)}" fill="#1b1722"/>`;
    }
    return {
      defs: grad("wall", [0, 0, 0, 1], [[0, "#2a1c2e"], [0.6, "#5a3a3a"], [1, "#8a5a44"]]) + grad("floor", [0, 0, 0, 1], [[0, "#3a2e34"], [1, "#12101a"]]) + radial("lamp", [[0, "#ffe2a0", 0.9], [1, "#ffe2a0", 0]]),
      body: `<rect width="${W}" height="${H}" fill="url(#wall)"/>
      <path d="M0 0 H${W} V${H * 0.38} A${W / 2} ${H * 0.38} 0 0 0 0 ${H * 0.38} Z" fill="#1c1424"/>
      ${arches}
      <circle cx="${W / 2}" cy="${H * 0.46}" r="${W * 0.5}" fill="url(#lamp)" fill-opacity=".5"/>
      <rect y="${H * 0.7}" width="${W}" height="${H}" fill="url(#floor)"/>
      ${blur(16, `<rect x="${W * 0.2}" y="${H * 0.72}" width="${W * 0.6}" height="${H * 0.25}" fill="#f2c88a" fill-opacity=".35"/>`)}
      ${blur(4, people)}
      ${bokeh(R, W, H, 40, ["#ffd9a0", "#ffffff", "#ffb870"], [8, 28], 0.45, [0, 0.3, 1, 0.95])}`,
    };
  },

  // 夕暮れの交差点とネオン
  crossing({ W, H, R }) {
    const vx = W * 0.5;
    const vy = H * 0.5;
    let stripes = "";
    for (let i = 0; i < 12; i++) {
      const y0 = vy + (H - vy) * (i / 12) ** 1.6;
      const y1 = vy + (H - vy) * ((i + 0.55) / 12) ** 1.6;
      const spread = (y) => (y - vy) * 2.6;
      stripes += `<polygon points="${vx - spread(y0)},${y0} ${vx + spread(y0)},${y0} ${vx + spread(y1)},${y1} ${vx - spread(y1)},${y1}" fill="#f3f0e8" fill-opacity=".75"/>`;
    }
    let signs = "";
    const colors = ["#ff3d9a", "#33d6ff", "#ffd23a", "#ff6a3a", "#a066ff", "#3dffa0"];
    for (let i = 0; i < 16; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side < 0 ? W * (0.02 + R() * 0.3) : W * (0.68 + R() * 0.3);
      const y = H * (0.1 + R() * 0.38);
      signs += `<rect x="${f(x)}" y="${f(y)}" width="${f(40 + R() * 70)}" height="${f(60 + R() * 120)}" fill="${colors[Math.floor(R() * colors.length)]}" fill-opacity=".9"/>`;
    }
    let crowd = "";
    for (let i = 0; i < 40; i++) {
      const y = H * (0.58 + R() * 0.3);
      const x = W * R();
      const s = 0.4 + ((y - vy) / (H - vy)) * 1.6;
      crowd += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(14 * s)}" ry="${f(42 * s)}" fill="#14121c" fill-opacity=".85"/><circle cx="${f(x)}" cy="${f(y - 48 * s)}" r="${f(9 * s)}" fill="#14121c"/>`;
    }
    return {
      defs: grad("sky", [0, 0, 0, 1], [[0, "#10163a"], [0.5, "#4a3a7a"], [1, "#e0709a"]]) + grad("road", [0, 0, 0, 1], [[0, "#2a2a3a"], [1, "#0e0e16"]]),
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      <polygon points="0,0 ${W * 0.36},${H * 0.2} ${W * 0.36},${vy} 0,${H * 0.78}" fill="#1a1630"/>
      <polygon points="${W},0 ${W * 0.64},${H * 0.2} ${W * 0.64},${vy} ${W},${H * 0.78}" fill="#1a1630"/>
      <rect x="${W * 0.36}" y="${H * 0.25}" width="${W * 0.28}" height="${H * 0.25}" fill="#241e44"/>
      ${blur(2, signs)}
      ${blur(16, signs)}
      <polygon points="${vx - 12},${vy} ${vx + 12},${vy} ${W * 1.2},${H} ${-W * 0.2},${H}" fill="url(#road)"/>
      ${stripes}
      ${blur(4, crowd)}
      ${bokeh(R, W, H, 50, ["#ff3d9a", "#33d6ff", "#ffd23a", "#ffffff"], [8, 30], 0.5, [0, 0.1, 1, 0.9])}`,
    };
  },

  // 夜のビルとネオン看板。縦長
  neon({ W, H, R }) {
    let grid = "";
    for (let y = H * 0.05; y < H * 0.9; y += 38) {
      for (let x = W * 0.08; x < W * 0.92; x += 34) grid += `<rect x="${f(x)}" y="${f(y)}" width="20" height="24" fill="${R() < 0.45 ? ["#ffe6a0", "#cfe8ff", "#ffd0a0"][Math.floor(R() * 3)] : "#161a30"}"/>`;
    }
    const sign = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
    return {
      defs: grad("sky", [0, 0, 0, 1], [[0, "#090c22"], [1, "#2a2058"]]),
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      <rect x="${W * 0.04}" y="0" width="${W * 0.92}" height="${H * 0.93}" fill="#1c2040"/>
      ${grid}
      ${blur(16, sign(W * 0.1, H * 0.2, 120, 360, "#ff3d9a") + sign(W * 0.72, H * 0.4, 110, 320, "#33d6ff") + sign(W * 0.4, H * 0.6, 200, 90, "#ffd23a"))}
      ${sign(W * 0.1, H * 0.2, 120, 360, "#ff5aa8")}${sign(W * 0.72, H * 0.4, 110, 320, "#4ad8ff")}${sign(W * 0.4, H * 0.6, 200, 90, "#ffe060")}
      <rect y="${H * 0.93}" width="${W}" height="${H}" fill="#0c0c16"/>
      ${bokeh(R, W, H, 50, ["#ff3d9a", "#33d6ff", "#ffd23a", "#ffffff"], [10, 40], 0.5, [0, 0.55, 1, 1])}`,
    };
  },

  // 市場の屋台
  market({ W, H, R }) {
    let awnings = "";
    const cols = [["#d8322b", "#fff3e0"], ["#1f5aa6", "#fff3e0"], ["#2f8a4a", "#fff3e0"]];
    for (let s = 0; s < 3; s++) {
      const x0 = (W / 3) * s;
      for (let i = 0; i < 10; i++) awnings += `<polygon points="${x0 + i * (W / 30)},${H * 0.12} ${x0 + (i + 1) * (W / 30)},${H * 0.12} ${x0 + (i + 1) * (W / 30) + 10},${H * 0.34} ${x0 + i * (W / 30) + 10},${H * 0.34}" fill="${cols[s][i % 2]}"/>`;
    }
    let goods = "";
    for (let i = 0; i < 90; i++) {
      const x = W * R();
      const y = H * (0.58 + R() * 0.2);
      goods += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(18 + R() * 14)}" ry="${f(10 + R() * 8)}" fill="${["#ff7a4a", "#ffb08a", "#ffe9d8", "#e23a3a", "#ffcf6a", "#f4f0e8"][Math.floor(R() * 6)]}"/>`;
    }
    let lamps = "";
    for (let i = 0; i < 9; i++) lamps += `<ellipse cx="${W * (0.08 + i * 0.105)}" cy="${H * (0.4 + R() * 0.06)}" rx="22" ry="30" fill="#ff5b3b"/><rect x="${W * (0.08 + i * 0.105) - 14}" y="${H * 0.4 - 38 + R() * 4}" width="28" height="8" fill="#201816"/>`;
    return {
      defs: grad("bg", [0, 0, 0, 1], [[0, "#f6e0c0"], [1, "#caa27a"]]) + grad("floor", [0, 0, 0, 1], [[0, "#6a5a4c"], [1, "#2e2822"]]),
      body: `<rect width="${W}" height="${H}" fill="url(#bg)"/>
      ${blur(8, `<rect x="0" y="${H * 0.34}" width="${W}" height="${H * 0.3}" fill="#8a5a3a" fill-opacity=".7"/>`)}
      ${blur(2, awnings)}
      ${blur(2, lamps)}
      <rect y="${H * 0.62}" width="${W}" height="${H * 0.1}" fill="#c9b79c"/>
      <rect y="${H * 0.72}" width="${W}" height="${H}" fill="url(#floor)"/>
      ${blur(2, goods)}
      ${bokeh(R, W, H, 40, ["#ffcf7a", "#ffffff", "#ff9a6a"], [10, 36], 0.4, [0, 0.3, 1, 1])}`,
    };
  },

  // 海鮮丼を真上から。縦長
  bowl({ W, H, R }) {
    const cx = W * 0.5;
    const cy = H * 0.5;
    let fish = "";
    const tones = ["#ff6a4a", "#ff8a6a", "#ffd0b8", "#e83a3a", "#ffa070", "#fff0e4"];
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 * 2.2;
      const d = 40 + (i / 26) * 230;
      fish += `<rect x="${f(cx + Math.cos(a) * d - 46)}" y="${f(cy + Math.sin(a) * d - 26)}" width="92" height="52" rx="22" fill="${tones[i % 6]}" transform="rotate(${f(a * 57)} ${f(cx + Math.cos(a) * d)} ${f(cy + Math.sin(a) * d)})"/>`;
    }
    let onion = "";
    for (let i = 0; i < 70; i++) onion += `<circle cx="${f(cx + (R() - 0.5) * 460)}" cy="${f(cy + (R() - 0.5) * 460)}" r="${f(3 + R() * 4)}" fill="#7acb5a"/>`;
    return {
      defs:
        grad("wood", [0, 0, 1, 1], [[0, "#9a6a40"], [0.5, "#b4824f"], [1, "#7a4e2c"]]) +
        radial("rice", [[0, "#fffdf4"], [1, "#efe6d2"]]) +
        grad("bowlg", [0, 0, 1, 1], [[0, "#2a2024"], [1, "#0e0a0c"]]),
      body: `<rect width="${W}" height="${H}" fill="url(#wood)"/>
      ${[...Array(24)].map((_, i) => `<rect y="${i * 52}" width="${W}" height="2" fill="#4a2e18" fill-opacity="${f(0.1 + R() * 0.2)}"/>`).join("")}
      ${blur(16, `<circle cx="${cx + 24}" cy="${cy + 34}" r="${W * 0.42}" fill="#000" fill-opacity=".5"/>`)}
      <circle cx="${cx}" cy="${cy}" r="${W * 0.41}" fill="url(#bowlg)"/>
      <circle cx="${cx}" cy="${cy}" r="${W * 0.37}" fill="url(#rice)"/>
      ${fish}
      ${onion}
      <ellipse cx="${cx + 20}" cy="${cy - 10}" rx="34" ry="24" fill="#8ac05a"/>
      <circle cx="${cx}" cy="${cy}" r="${W * 0.41}" fill="none" stroke="#fff" stroke-opacity=".15" stroke-width="6"/>
      <g transform="rotate(-14 ${W * 0.85} ${H * 0.82})"><rect x="${W * 0.5}" y="${H * 0.84}" width="${W * 0.5}" height="12" rx="6" fill="#d8c09a"/><rect x="${W * 0.5}" y="${H * 0.87}" width="${W * 0.5}" height="12" rx="6" fill="#c9b088"/></g>
      ${blur(2, `<ellipse cx="${W * 0.16}" cy="${H * 0.88}" rx="70" ry="60" fill="#f4f0e8"/><ellipse cx="${W * 0.16}" cy="${H * 0.88}" rx="42" ry="34" fill="#3a2a1c"/>`)}`,
    };
  },

  // カフェのテーブル
  cafe({ W, H, R }) {
    const latte = [...Array(6)].map((_, i) => `<ellipse cx="${W * 0.38}" cy="${H * 0.52}" rx="${f(112 - i * 18)}" ry="${f(66 - i * 10)}" fill="${i % 2 ? "#c58b5e" : "#f1e1c8"}"/>`).join("");
    return {
      defs:
        grad("bg", [0, 0, 0, 1], [[0, "#cfd8d4"], [0.45, "#e9d8bc"], [1, "#b88a58"]]) +
        grad("wood", [0, 0, 0, 1], [[0, "#9a6a3c"], [1, "#5a3a20"]]) +
        grad("light", [0, 0, 1, 1], [[0, "#fff6d8", 0.65], [1, "#fff6d8", 0]]),
      body: `<rect width="${W}" height="${H}" fill="url(#bg)"/>
      ${bokeh(R, W, H, 40, ["#fff6d8", "#ffe0a0", "#cfe8d8", "#ffffff"], [18, 60], 0.5, [0, 0, 1, 0.5])}
      ${blur(16, `<rect x="${W * 0.05}" y="${H * 0.08}" width="${W * 0.2}" height="${H * 0.35}" fill="#fff" fill-opacity=".8"/>`)}
      <rect y="${H * 0.44}" width="${W}" height="${H}" fill="url(#wood)"/>
      ${[...Array(18)].map((_, i) => `<path d="M0 ${H * 0.46 + i * 34} Q${W * 0.5} ${H * 0.46 + i * 34 + (R() - 0.5) * 16} ${W} ${H * 0.46 + i * 34}" stroke="#2e1a0c" stroke-opacity=".22" stroke-width="2" fill="none"/>`).join("")}
      ${blur(8, `<ellipse cx="${W * 0.4}" cy="${H * 0.74}" rx="230" ry="60" fill="#000" fill-opacity=".45"/><ellipse cx="${W * 0.77}" cy="${H * 0.76}" rx="190" ry="48" fill="#000" fill-opacity=".4"/>`)}
      <ellipse cx="${W * 0.38}" cy="${H * 0.6}" rx="215" ry="62" fill="#efe8dc"/>
      <ellipse cx="${W * 0.38}" cy="${H * 0.56}" rx="150" ry="100" fill="#fffaf0"/>
      <ellipse cx="${W * 0.38}" cy="${H * 0.52}" rx="124" ry="74" fill="#3a2214"/>
      ${latte}
      <path d="M${W * 0.38 - 50} ${H * 0.52 - 12} q50 -44 100 0 q-50 30 -100 0" fill="#fffaf0" fill-opacity=".85"/>
      <ellipse cx="${W * 0.75}" cy="${H * 0.66}" rx="190" ry="66" fill="#f8f2e6"/>
      <path d="M${W * 0.75 - 110} ${H * 0.66 - 6} L${W * 0.75} ${H * 0.66 - 96} L${W * 0.75 + 110} ${H * 0.66 - 6} Z" fill="#f6dbb8"/>
      <path d="M${W * 0.75 - 110} ${H * 0.66 - 6} L${W * 0.75 + 110} ${H * 0.66 - 6} L${W * 0.75 + 100} ${H * 0.66 + 14} L${W * 0.75 - 100} ${H * 0.66 + 14} Z" fill="#b4673a"/>
      <circle cx="${W * 0.75 + 10}" cy="${H * 0.66 - 104}" r="14" fill="#d8322b"/>
      <rect width="${W}" height="${H}" fill="url(#light)"/>`,
    };
  },

  // 美術館のような白い建物。縦長
  museum({ W, H, R }) {
    const base = H * 0.78;
    let columns = "";
    for (let i = 0; i < 7; i++) columns += `<rect x="${W * 0.16 + i * W * 0.11}" y="${base - H * 0.34}" width="${W * 0.05}" height="${H * 0.34}" fill="#efe8da"/><rect x="${W * 0.16 + i * W * 0.11 - 6}" y="${base - H * 0.36}" width="${W * 0.05 + 12}" height="14" fill="#d9d0be"/>`;
    return {
      defs: grad("sky", [0, 0, 0, 1], [[0, "#3f86d6"], [0.7, "#9cc8ee"], [1, "#f6e6cc"]]) + grad("wall", [0, 0, 1, 0], [[0, "#cfc6b4"], [0.5, "#f4eee0"], [1, "#bfb6a2"]]),
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      ${cloudStreaks(R, W, H, 0.05, 0.3, "#ffffff", 6, 0.8)}
      <polygon points="${W * 0.1},${base - H * 0.37} ${W * 0.5},${base - H * 0.55} ${W * 0.9},${base - H * 0.37}" fill="url(#wall)"/>
      <rect x="${W * 0.1}" y="${base - H * 0.37}" width="${W * 0.8}" height="${H * 0.03}" fill="#e2d9c6"/>
      <rect x="${W * 0.1}" y="${base - H * 0.34}" width="${W * 0.8}" height="${H * 0.34}" fill="#3a3a44"/>
      ${columns}
      ${[0, 1, 2, 3, 4].map((i) => `<rect x="${W * 0.08 - i * 14}" y="${base + i * 22}" width="${W * 0.84 + i * 28}" height="22" fill="${i % 2 ? "#d8cfbd" : "#ece4d2"}"/>`).join("")}
      <rect y="${base + 110}" width="${W}" height="${H}" fill="#9a9488"/>
      ${blur(4, tree(R, W * 0.04, base + 40, 180, ["#1e3a22", "#2e5a30", "#3e7a3a"]) + tree(R, W * 0.98, base + 50, 200, ["#1e3a22", "#2e5a30", "#3e7a3a"]))}`,
    };
  },

  // 夕焼けの湾とレインボーブリッジ風の吊り橋
  bay({ W, H, R }) {
    const hy = H * 0.58;
    const towerX = [W * 0.3, W * 0.68];
    let bridge = `<rect x="0" y="${hy - 40}" width="${W}" height="10" fill="#3a2a40"/>`;
    for (const x of towerX) bridge += `<rect x="${x - 7}" y="${hy - 330}" width="14" height="${330}" fill="#3a2a40"/><rect x="${x - 26}" y="${hy - 250}" width="52" height="8" fill="#3a2a40"/><rect x="${x - 22}" y="${hy - 170}" width="44" height="8" fill="#3a2a40"/>`;
    bridge += `<path d="M0 ${hy - 70} Q${towerX[0] / 2} ${hy - 20} ${towerX[0]} ${hy - 320} Q${(towerX[0] + towerX[1]) / 2} ${hy + 10} ${towerX[1]} ${hy - 320} Q${(towerX[1] + W) / 2} ${hy - 20} ${W} ${hy - 70}" stroke="#3a2a40" stroke-width="5" fill="none"/>`;
    for (let x = 20; x < W; x += 26) {
      bridge += `<line x1="${x}" y1="${hy - 40}" x2="${x}" y2="${hy - 40 - Math.max(10, 50 - Math.abs(x - W / 2) * 0.04)}" stroke="#3a2a40" stroke-width="2"/>`;
    }
    let streaks = "";
    for (let i = 0; i < 40; i++) streaks += `<rect x="${f(W * 0.5 + (R() - 0.5) * W * 0.5 * (1 - i / 60))}" y="${f(hy + 10 + i * (H * 0.4) / 40)}" width="${f(60 + R() * 220)}" height="${f(3 + R() * 5)}" fill="#ffd9a0" fill-opacity="${f(0.2 + R() * 0.5)}"/>`;
    return {
      defs: grad("sky", [0, 0, 0, 1], [[0, "#3a2a6a"], [0.35, "#c05a7a"], [0.7, "#ff9a5a"], [1, "#ffd08a"]]) + grad("sea", [0, 0, 0, 1], [[0, "#e49a6a"], [0.2, "#7a5a7a"], [1, "#1c1a38"]]) + radial("sun", [[0, "#fff6d0"], [0.3, "#ffd98a", 0.8], [1, "#ff9a5a", 0]]),
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      <circle cx="${W * 0.5}" cy="${hy - 30}" r="${W * 0.3}" fill="url(#sun)"/>
      ${cloudStreaks(R, W, H, 0.12, 0.5, "#ffb7a0", 6, 0.5)}
      ${blur(2, buildings(R, W, hy, [H * 0.03, H * 0.15], "#5a4068", { opacity: 0.8, wmin: 30, wmax: 70 }))}
      ${bridge}
      <rect y="${hy}" width="${W}" height="${H}" fill="url(#sea)"/>
      ${blur(4, streaks)}
      ${bokeh(R, W, H, 24, ["#ffd9a0", "#ffffff"], [6, 18], 0.4, [0, 0.62, 1, 1])}`,
    };
  },

  // 水面に映る夕日。縦長
  sea({ W, H, R }) {
    const hy = H * 0.5;
    let streaks = "";
    for (let i = 0; i < 70; i++) {
      const t = i / 70;
      streaks += `<rect x="${f(W * 0.55 - (30 + 220 * t) * (0.4 + R() * 0.6))}" y="${f(hy + 10 + t * H * 0.46)}" width="${f((30 + 420 * t) * (0.4 + R() * 0.6))}" height="${f(2 + R() * 6)}" fill="#ffe0a0" fill-opacity="${f(0.15 + R() * 0.6 * (1 - t))}"/>`;
    }
    return {
      defs: grad("sky", [0, 0, 0, 1], [[0, "#2c3a78"], [0.4, "#b05a8a"], [0.75, "#ff945a"], [1, "#ffd08a"]]) + grad("sea", [0, 0, 0, 1], [[0, "#e49a6a"], [0.12, "#6a4a7a"], [1, "#10142e"]]) + radial("sun", [[0, "#fff6d0"], [0.3, "#ffd98a", 0.8], [1, "#ff9a5a", 0]]),
      body: `<rect width="${W}" height="${H}" fill="url(#sky)"/>
      <circle cx="${W * 0.55}" cy="${hy - 30}" r="${W * 0.5}" fill="url(#sun)"/>
      <circle cx="${W * 0.55}" cy="${hy - 30}" r="${W * 0.045}" fill="#fff6d0"/>
      ${cloudStreaks(R, W, H, 0.12, 0.45, "#ffa89a", 7, 0.5)}
      ${blur(2, `<polygon points="0,${hy} 0,${hy - 70} ${W * 0.2},${hy - 30} ${W * 0.34},${hy - 52} ${W * 0.5},${hy}" fill="#4a3a60" fill-opacity=".75"/>`)}
      <rect y="${hy}" width="${W}" height="${H}" fill="url(#sea)"/>
      ${blur(2, streaks)}
      ${bokeh(R, W, H, 16, ["#ffe0a0", "#ffffff"], [6, 16], 0.4, [0.2, 0.55, 1, 1])}`,
    };
  },
};

// ---- 作る写真の一覧（place-n の名前は seed.mjs と対応する） ----
const L = [1200, 800];
const P = [800, 1200];
const photos = [
  ["tokyo-tower-1", L, "skyline", { tower: "tokyo", hot: true }, 11],
  ["tokyo-tower-2", P, "night", { tower: "tokyo" }, 12],
  ["tokyo-tower-3", L, "night", {}, 13],
  ["sensoji-1", P, "lantern", {}, 21],
  ["sensoji-2", L, "street", {}, 22],
  ["sensoji-3", L, "pagoda", {}, 23],
  ["shinjuku-gyoen-1", L, "park", {}, 31],
  ["shinjuku-gyoen-2", P, "treePath", {}, 32],
  ["shinjuku-gyoen-3", L, "pond", {}, 33],
  ["tokyo-station-1", L, "station", {}, 41],
  ["tokyo-station-2", P, "hall", {}, 42],
  ["shibuya-1", L, "crossing", {}, 51],
  ["shibuya-2", P, "neon", {}, 52],
  ["tsukiji-1", L, "market", {}, 61],
  ["tsukiji-2", P, "bowl", {}, 62],
  ["tsukiji-3", L, "cafe", {}, 63],
  ["ueno-1", L, "cherry", {}, 71],
  ["ueno-2", P, "museum", {}, 72],
  ["ueno-3", L, "park", { autumn: true }, 73],
  ["skytree-1", P, "skyline", { tower: "sky" }, 81],
  ["odaiba-1", L, "bay", {}, 91],
  ["odaiba-2", P, "sea", {}, 92],
];

function svgOf(name, [W, H], scene, options, seed) {
  const R = seeded(seed);
  const { defs, body } = scenes[scene]({ W, H, R, ...options });
  const filters = [2, 4, 8, 16, 30]
    .map((n) => `<filter id="b${n}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${n}"/></filter>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>${defs}${filters}
    <filter id="soft"><feGaussianBlur stdDeviation="0.7"/></filter>
    <filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="${seed}"/><feColorMatrix type="matrix" values="0.6 0.6 0.6 0 -0.3  0.6 0.6 0.6 0 -0.3  0.6 0.6 0.6 0 -0.3  0 0 0 0 1"/></filter>
    <radialGradient id="vig" cx="50%" cy="48%" r="75%"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.5"/></radialGradient>
  </defs>
  <g filter="url(#soft)">${body}</g>
  <rect width="${W}" height="${H}" fill="url(#vig)"/>
  <rect width="${W}" height="${H}" filter="url(#grain)" opacity="0.16" style="mix-blend-mode:overlay"/>
</svg>`;
}

mkdirSync(outDir, { recursive: true });
const work = mkdtempSync(path.join(tmpdir(), "osusume-photos-"));
const only = process.argv[2];
try {
  for (const [name, size, scene, options, seed] of photos) {
    if (only && !name.includes(only)) continue;
    const html = path.join(work, `${name}.html`);
    const png = path.join(work, `${name}.png`);
    writeFileSync(html, `<!doctype html><html><body style="margin:0;background:#000">${svgOf(name, size, scene, options, seed)}</body></html>`);
    execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1", `--window-size=${size[0]},${size[1]}`, `--screenshot=${png}`, `file://${html}`], { stdio: "ignore" });
    const jpg = path.join(outDir, `${name}.jpg`);
    for (const quality of [78, 70, 62, 54, 46, 38]) {
      execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", String(quality), png, "--out", jpg], { stdio: "ignore" });
      if (statSync(jpg).size <= MAX_BYTES) break;
    }
    console.log(`${name}.jpg  ${size.join("x")}  ${(statSync(jpg).size / 1024).toFixed(0)} KB`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`${readdirSync(outDir).filter((n) => n.endsWith(".jpg") && !n.endsWith("-s.jpg")).length} 枚`);
