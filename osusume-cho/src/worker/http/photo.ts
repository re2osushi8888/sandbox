import type { StoredPhoto } from "../domain/photo";
import type { PhotoStoragePort } from "../ports/photos";

/**
 * 写真を返す。友達向けと自分向けで同じヘッダーを使い、キャッシュの長さだけ変える。中身が無ければ null。
 * size=small は、小さな版があればそれを、無ければ（中身が欠けていても）元の写真を返す
 */
export const photoResponse =
  ({ open }: Pick<PhotoStoragePort, "open">) =>
  async ({ key, smallKey, contentType }: StoredPhoto, { cacheControl, size }: { cacheControl: string; size: string | undefined }): Promise<Response | null> => {
    const small = size === "small" && smallKey ? await open(smallKey) : null;
    const body = small ?? (await open(key));
    if (!body) return null;
    return new Response(body, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": cacheControl,
        "X-Content-Type-Options": "nosniff",
        // SVG を直接開かれてもスクリプトが動かないようにする
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      },
    });
  };
