import { badRequest, HttpError, ownerNotFound, readLimited } from "./http";
import { assertCleanJpeg } from "./jpeg";

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTOS_PER_PLACE = 10;

/** 写真を返す。友達向けと自分向けで同じヘッダーを使い、キャッシュの長さだけ変える */
export async function streamPhoto(
  bucket: R2Bucket,
  photo: { r2_key: string; content_type: string },
  cacheControl: string,
): Promise<Response | null> {
  const object = await bucket.get(photo.r2_key);
  if (!object) return null;
  return new Response(object.body, {
    headers: {
      "Content-Type": photo.content_type,
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
      // SVG を直接開かれてもスクリプトが動かないようにする
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}

const tooMany = () => badRequest(`写真は1か所に${MAX_PHOTOS_PER_PLACE}枚までです`);

/**
 * JPEG を1枚追加する。R2 に置いてから DB に書く。途中で失敗しても残るのは
 * 使われない R2 のオブジェクトだけで、中身の無い写真の行はできない
 */
export async function addPhoto(env: Cloudflare.Env, userId: string, placeId: string, request: Request): Promise<string> {
  const place = await env.DB.prepare(
    "SELECT (SELECT COUNT(*) FROM photos WHERE place_id = p.id) AS count FROM places p WHERE p.id = ? AND p.user_id = ?",
  )
    .bind(placeId, userId)
    .first<{ count: number }>();
  if (!place) throw ownerNotFound("この場所");
  if (place.count >= MAX_PHOTOS_PER_PLACE) throw tooMany();

  if (request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "image/jpeg") {
    throw badRequest("JPEG の画像だけ送れます");
  }
  const bytes = await readLimited(request, MAX_PHOTO_BYTES);
  if (!bytes) throw new HttpError(413, "写真は5MBまでです");
  assertCleanJpeg(bytes);

  const id = crypto.randomUUID();
  const key = `photos/${placeId}/${id}.jpg`;
  await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: "image/jpeg" } });
  // 同時に送られても10枚を超えないよう、数えて入れるのを1文にする
  const { meta } = await env.DB.prepare(
    `INSERT INTO photos (id, place_id, r2_key, content_type, position)
     SELECT ?1, ?2, ?3, 'image/jpeg', COALESCE((SELECT MAX(position) + 1 FROM photos WHERE place_id = ?2), 0)
     WHERE (SELECT COUNT(*) FROM photos WHERE place_id = ?2) < ?4`,
  )
    .bind(id, placeId, key, MAX_PHOTOS_PER_PLACE)
    .run();
  if (meta.changes === 0) {
    await env.PHOTOS.delete(key);
    throw tooMany();
  }
  return id;
}

/** 行を先に消し、そのあとで R2 を消す。R2 の削除に失敗しても、消えた写真を指す行は残らない */
export async function deletePhotoObjects(bucket: R2Bucket, keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  try {
    await bucket.delete(keys);
  } catch (error) {
    console.error("R2 の写真を消せませんでした（使われないオブジェクトが残ります）", keys, error);
  }
}
