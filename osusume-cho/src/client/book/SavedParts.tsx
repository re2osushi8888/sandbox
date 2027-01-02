import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { PlaceMemo, SavedListResponse } from "../../shared/types";
import { t } from "../i18n";
import { messageOf, ownerApi } from "../lib/api";
import { store } from "../lib/device";
import { ownerKeys, patchData, savedListOptions } from "../lib/queries";
import { confirmAction, toast } from "../ui/feedback";
import { memoDraftKey, MemoEditor, type Memos } from "./Memos";

// 保存したリストの、メモの読み書きと「保存をやめる」。リンクの画面と、「友達」タブから開く画面で同じものを使う

/** 保存した1件の内容から、メモの読み書きの口を作る。まだ読めていなければ null */
export function useSavedMemos(userId: string | null, listId: string | undefined, data: SavedListResponse | undefined): Memos | null {
  const client = useQueryClient();
  return useMemo(() => {
    if (!userId || !listId || !data) return null;
    const { queryKey } = savedListOptions(userId, listId);
    return {
      userId,
      listId,
      memoOf: (placeId) => data.placeMemos.find((m) => m.placeId === placeId)?.memo ?? "",
      write: async (placeId, memo) => {
        try {
          await ownerApi.writeMemo(listId, placeId, memo);
        } catch (error) {
          // 送った人が止めたあとなら、画面もそれに合わせる。打った文字は下書きに残っている
          void client.invalidateQueries({ queryKey });
          throw error;
        }
        await patchData<SavedListResponse>(client, queryKey, (now) => {
          if (placeId === null) return { ...now, memo };
          const name = now.book?.places.find((p) => p.id === placeId)?.name ?? now.placeMemos.find((m) => m.placeId === placeId)?.name ?? "";
          const rest = now.placeMemos.filter((m) => m.placeId !== placeId);
          return { ...now, placeMemos: memo ? [...rest, { placeId, name, memo }] : rest };
        });
        void client.invalidateQueries({ queryKey: ownerKeys.saved(userId), exact: true });
      },
    };
  }, [userId, listId, data, client]);
}

/** リスト全体のメモ。空のうちは、ボタンだけを出す */
export function ListMemo({ memos, saved }: { memos: Memos; saved: string }) {
  const [open, setOpen] = useState(() => saved !== "" || store.get(memoDraftKey(memos.userId, memos.listId, null)) !== null);
  return open || saved ? (
    <MemoEditor key={memos.listId} memos={memos} placeId={null} saved={saved} />
  ) : (
    <button type="button" className="btn btn-plain btn-block memo-open" onClick={() => setOpen(true)}>
      {t.memo.addList}
    </button>
  );
}

/** いま見られない場所のメモ。読むことと、消すことができる */
export function OrphanMemos({ memos, items }: { memos: Memos; items: PlaceMemo[] }) {
  if (items.length === 0) return null;
  const remove = async (item: PlaceMemo) => {
    if (!(await confirmAction(t.memo.deleteTitle(item.name), t.cannotUndo, t.memo.delete, true))) return;
    try {
      await memos.write(item.placeId, "");
      store.remove(memoDraftKey(memos.userId, memos.listId, item.placeId));
    } catch (error) {
      toast(messageOf(error), "error");
    }
  };
  return (
    <ul className="memo-orphans">
      {items.map((item) => {
        // 保存できないまま、見られなくなった文字があれば、それも読めるようにする
        const draft = store.get<string>(memoDraftKey(memos.userId, memos.listId, item.placeId));
        return (
          <li key={item.placeId} className="memo">
            <p className="memo-name">{item.name}</p>
            <p className="memo-text">{item.memo}</p>
            {draft !== null && draft !== item.memo && <p className="memo-text memo-unsent">{t.memo.unsent(draft)}</p>}
            <button type="button" className="text-btn" aria-label={t.memo.deleteFor(item.name)} onClick={() => void remove(item)}>
              {t.memo.delete}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** 保存をやめる。メモがあれば、消えることを確かめる */
export function RemoveSaved({ userId, listId, memos, onRemoved }: { userId: string; listId: string; memos: number; onRemoved: () => void }) {
  const client = useQueryClient();
  const remove = async () => {
    if (memos > 0 && !(await confirmAction(t.savedList.removeTitle, t.savedList.removeBody(memos), t.savedList.remove, true))) return;
    try {
      await ownerApi.removeSaved(listId);
      for (const key of store.keys()) if (key.startsWith(memoDraftKey(userId, listId, null))) store.remove(key);
      await patchData<{ listId: string }[]>(client, ownerKeys.saved(userId), (all) => all.filter((l) => l.listId !== listId));
      toast(t.savedList.removed);
      onRemoved();
    } catch (error) {
      toast(messageOf(error), "error");
    }
  };
  return (
    <button type="button" className="link-btn saved-remove" onClick={() => void remove()}>
      {t.savedList.remove}
    </button>
  );
}
