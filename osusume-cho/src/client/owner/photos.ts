import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { messageOf, ownerApi, uploadPhoto } from "../lib/api";
import { uid } from "../lib/device";
import { processPhoto } from "../lib/photo";

export interface PhotoItem {
  key: string;
  status: "processing" | "ready" | "uploading" | "done" | "error";
  /** error のとき、どの段階で失敗したか */
  stage?: "process" | "upload";
  progress: number;
  thumbUrl?: string;
  message?: string;
}

interface Internal extends PhotoItem {
  file?: File;
  blob?: Blob;
  small?: Blob;
}

/**
 * 選んだ写真の処理と送信。場所を先に保存してから送るので、失敗しても文章は失われず、
 * 再送しても場所は増えない（場所の id は呼び出し側が持つ）。重い処理は1枚ずつ
 */
export function usePhotoQueue() {
  const store = useRef<Internal[]>([]);
  const [items, setItems] = useState<PhotoItem[]>([]);
  const pending = useRef(new Map<string, Promise<void>>());

  const publish = useCallback(() => setItems(store.current.map(({ file: _f, blob: _b, ...view }) => view)), []);
  const patch = useCallback(
    (key: string, change: Partial<Internal>) => {
      const i = store.current.findIndex((p) => p.key === key);
      if (i >= 0) store.current[i] = { ...store.current[i]!, ...change };
      publish();
    },
    [publish],
  );

  const processOne = useCallback(
    (key: string) => {
      const item = store.current.find((p) => p.key === key);
      if (!item?.file) return;
      patch(key, { status: "processing", stage: undefined, message: undefined });
      const job = processPhoto(item.file).then(
        ({ blob, small, thumb }) => {
          // 取り消されていたら、作った分は捨てる
          if (!store.current.some((p) => p.key === key)) return;
          patch(key, { status: "ready", blob, small, file: undefined, thumbUrl: URL.createObjectURL(thumb), progress: 0 });
        },
        (error: unknown) => patch(key, { status: "error", stage: "process", message: error instanceof Error ? error.message : t.errors.photoFailed }),
      );
      pending.current.set(key, job.finally(() => void pending.current.delete(key)));
    },
    [patch],
  );

  const add = useCallback(
    (files: File[]) => {
      for (const file of files) {
        const key = uid();
        store.current.push({ key, file, status: "processing", progress: 0 });
        processOne(key);
      }
      publish();
    },
    [processOne, publish],
  );

  const remove = useCallback(
    (key: string) => {
      const item = store.current.find((p) => p.key === key);
      if (item?.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
      store.current = store.current.filter((p) => p.key !== key);
      publish();
    },
    [publish],
  );

  const uploadOne = useCallback(
    async (placeId: string, key: string): Promise<boolean> => {
      const item = store.current.find((p) => p.key === key);
      if (!item) return true;
      if (item.status === "done") return true;
      if (item.status === "error" && item.stage === "process") {
        processOne(key);
        await pending.current.get(key);
      }
      const ready = store.current.find((p) => p.key === key);
      if (!ready?.blob) return false;
      patch(key, { status: "uploading", progress: 0, message: undefined });
      try {
        const { id } = await uploadPhoto(placeId, ready.blob, (r) => patch(key, { progress: r }));
        // 小さな版の失敗は写真の保存を妨げない（なければ元の写真が使われる）
        if (ready.small) await ownerApi.uploadSmallPhoto(id, ready.small).catch(() => undefined);
        patch(key, { status: "done", progress: 1, blob: undefined, small: undefined });
        return true;
      } catch (error) {
        patch(key, { status: "error", stage: "upload", message: messageOf(error) });
        return false;
      }
    },
    [patch, processOne],
  );

  /** 縮小・変換の最中の写真が、すべて終わる（成功も失敗も）まで待つ */
  const settled = useCallback(async () => {
    while (pending.current.size > 0) await Promise.all([...pending.current.values()]);
  }, []);

  /** 残りをすべて送る。全部送れたら true。失敗した写真は、それぞれ error のまま残る（1 枚ずつ再送できる） */
  const uploadAll = useCallback(
    async (placeId: string): Promise<boolean> => {
      await settled();
      let ok = true;
      for (const { key } of [...store.current]) if (!(await uploadOne(placeId, key))) ok = false;
      return ok;
    },
    [settled, uploadOne],
  );

  useEffect(
    () => () => {
      for (const p of store.current) if (p.thumbUrl) URL.revokeObjectURL(p.thumbUrl);
    },
    [],
  );

  return { items, add, remove, reprocess: processOne, uploadOne, uploadAll, settled };
}
