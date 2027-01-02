import { useEffect } from "react";

// iPhone で http の LAN 上だと navigator.share / clipboard / randomUUID / geolocation は使えない。使う前に必ず確かめる

export const canShare = () => typeof navigator !== "undefined" && typeof navigator.share === "function";

/** コピーできたら true。clipboard が無ければ選択して execCommand、それも駄目なら false（画面の選択できる欄でコピーしてもらう） */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 権限が無いときは下の方法へ
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
  document.body.appendChild(area);
  area.focus();
  area.select();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

/** まだ届いていない文字をコピーする。失敗しても、届くのは呼んだ側で待つ */
export async function copyLater(text: Promise<string>): Promise<boolean> {
  try {
    if (navigator.clipboard?.write && typeof ClipboardItem === "function" && window.isSecureContext) {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((value) => new Blob([value], { type: "text/plain" })) })]);
      return true;
    }
  } catch {
    // 下の方法へ
  }
  return copyText(await text);
}

/** 共有シートを出せたら true。キャンセルも true（失敗扱いにしない） */
export async function shareLink(url: string, title: string, text?: string): Promise<boolean> {
  if (!canShare()) return false;
  try {
    await navigator.share({ url, title, text });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) return false;
  }
  return true;
}

export function uid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export type OriginKind = "local" | "lan" | "public";
export function originKind(hostname = location.hostname): OriginKind {
  if (hostname === "localhost" || hostname === "::1" || hostname === "[::1]" || /^127\./.test(hostname)) return "local";
  if (hostname.endsWith(".local") || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname)) return "lan";
  return "public";
}

/** キーボードが出ている間は下のタブを隠す。ビューポートの高さも CSS 変数に入れる */
export function useViewportVars() {
  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    const sync = () => {
      if (vv) {
        root.style.setProperty("--vv-h", `${vv.height}px`);
        root.style.setProperty("--vv-top", `${vv.offsetTop}px`);
      }
    };
    const isField = (el: EventTarget | null) =>
      el instanceof HTMLElement && (el.matches("textarea, select") || (el instanceof HTMLInputElement && !/^(checkbox|radio|button|submit|file|range)$/.test(el.type)));
    let timer = 0;
    let revealTimer = 0;
    // iOS は、内側のスクロール領域（fixed の面）の中のフィールドをキーボードの上まで動かしてくれないことがある。
    // 見える範囲が変わり終えたあとで、フォーカス中のフィールドを自分で見える位置へ寄せる
    const reveal = () => {
      const el = document.activeElement;
      if (isField(el)) (el as HTMLElement).scrollIntoView({ block: "nearest" });
    };
    const revealSoon = () => {
      clearTimeout(revealTimer);
      revealTimer = window.setTimeout(reveal, 120);
    };
    const onIn = (e: FocusEvent) => {
      if (isField(e.target)) {
        clearTimeout(timer);
        root.dataset.kb = "1";
        revealSoon();
        window.setTimeout(revealSoon, 450);
      }
    };
    const onOut = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => delete root.dataset.kb, 100);
    };
    sync();
    const onVvResize = () => {
      sync();
      revealSoon();
    };
    vv?.addEventListener("resize", onVvResize);
    vv?.addEventListener("scroll", sync);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      clearTimeout(revealTimer);
      vv?.removeEventListener("resize", onVvResize);
      vv?.removeEventListener("scroll", sync);
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);
}

export const store = {
  get<T>(key: string): T | null {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? null : (JSON.parse(raw) as T);
    } catch {
      return null;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // プライベートブラウズなどで書けないときは諦める
    }
  },
  /** 保存されている鍵の一覧（書けない環境では空） */
  keys(): string[] {
    try {
      return Object.keys(localStorage);
    } catch {
      return [];
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      // 同上
    }
  },
};

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** localStorage そのもの（取得の内容を残す persist.ts 用）。使えない（ブロックされている）ときは null */
export function safeStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
