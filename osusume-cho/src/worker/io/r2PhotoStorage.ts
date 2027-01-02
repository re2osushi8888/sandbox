import type { PhotoStoragePort } from "../ports/photos";

// R2 が1回に消せるのは 1000 件まで
const DELETE_AT_ONCE = 1000;

export const r2PhotoStorage = (bucket: R2Bucket): PhotoStoragePort => ({
  put: async (key, jpeg) => {
    await bucket.put(key, jpeg, { httpMetadata: { contentType: "image/jpeg" } });
  },
  open: async (key) => (await bucket.get(key))?.body ?? null,
  size: async (key) => (await bucket.head(key))?.size ?? null,
  remove: async (keys) => {
    for (let i = 0; i < keys.length; i += DELETE_AT_ONCE) {
      const some = keys.slice(i, i + DELETE_AT_ONCE);
      try {
        await bucket.delete(some);
      } catch (error) {
        console.error("R2 の写真を消せませんでした（使われないオブジェクトが残ります）", some, error);
      }
    }
  },
});
