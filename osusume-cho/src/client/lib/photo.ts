// 端末側で縮小して JPEG に描き直す。canvas に描くと撮影位置などの情報は残らず、HEIC も JPEG になる。
// iPhone はメモリが少ないので、1枚ずつ処理して、終わるたびに canvas と画像を手放す

export const MAX_EDGE = 1600;
const QUALITY = 0.85;
const THUMB_EDGE = 360;

let chain: Promise<unknown> = Promise.resolve();

export interface Processed {
  /** 送る本体（長辺 1600px 以下の JPEG） */
  blob: Blob;
  /** 画面に出す小さな版。大きな写真を何枚も画面に置いてメモリを使わないため */
  thumb: Blob;
}

/** 順番に1枚ずつ処理する */
export function processPhoto(file: File): Promise<Processed> {
  const run = chain.then(() => resize(file));
  chain = run.catch(() => undefined);
  return run;
}

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  try {
    // <img> は EXIF の向きを反映して描ける（Safari 13.1 以降、Chrome 81 以降）
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("この写真は読み込めませんでした");
  }
  return {
    source: img,
    width: img.naturalWidth,
    height: img.naturalHeight,
    release: () => {
      img.src = "";
      URL.revokeObjectURL(url);
    },
  };
}

async function resize(file: File): Promise<Processed> {
  const { source, width, height, release } = await decode(file);
  const canvas = document.createElement("canvas");
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("写真を処理できませんでした");
    // 透明部分が黒くならないよう、白で塗ってから描く
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
    if (!blob) throw new Error("写真を処理できませんでした");

    const small = document.createElement("canvas");
    try {
      const k = Math.min(1, THUMB_EDGE / Math.max(canvas.width, canvas.height));
      small.width = Math.max(1, Math.round(canvas.width * k));
      small.height = Math.max(1, Math.round(canvas.height * k));
      small.getContext("2d")!.drawImage(canvas, 0, 0, small.width, small.height);
      const thumb = await new Promise<Blob | null>((resolve) => small.toBlob(resolve, "image/jpeg", 0.8));
      return { blob, thumb: thumb ?? blob };
    } finally {
      small.width = small.height = 0;
    }
  } finally {
    release();
    canvas.width = canvas.height = 0;
  }
}
