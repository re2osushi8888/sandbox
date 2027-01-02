import { createContext, type ReactNode, useContext, useState } from "react";
import { t } from "../i18n";
import { messageOf } from "../lib/api";
import { store } from "../lib/device";
import { toast } from "../ui/feedback";
import { Spinner } from "../ui/parts";

// 保存したリストに書く「自分のメモ」。送った人の一言とは別の見た目にする。
// 打った文字は、保存できるまで端末に下書きとして残す（人ごと。別の人がログインしたら下書きは全部消える）

export interface Memos {
  /** 書いている人とリスト。下書きの鍵に使う */
  userId: string;
  listId: string;
  memoOf: (placeId: string) => string;
  /** null はリスト全体。空にすると消える。失敗したら投げる */
  write: (placeId: string | null, memo: string) => Promise<void>;
}

/** 保存したリストを開いているときだけ入る。ほかの画面では null */
const Ctx = createContext<Memos | null>(null);
export const useMemos = () => useContext(Ctx);
export function MemoProvider({ memos, children }: { memos: Memos | null; children: ReactNode }) {
  return <Ctx.Provider value={memos}>{children}</Ctx.Provider>;
}

export const memoDraftKey = (userId: string, listId: string, placeId: string | null) => `osusume:draft:memo:${userId}:${listId}:${placeId ?? ""}`;

/** 行に出す1行 */
export function MemoLine({ placeId }: { placeId: string }) {
  const memo = useMemos()?.memoOf(placeId);
  return memo ? (
    <span className="memo-line">
      <b>{t.memo.label}</b> {memo}
    </span>
  ) : null;
}

/** 詳細の場所ごとのメモと、リスト全体のメモの入力欄 */
export function MemoEditor({ memos, placeId, saved }: { memos: Memos; placeId: string | null; saved: string }) {
  const key = memoDraftKey(memos.userId, memos.listId, placeId);
  // null は、触っていない（保存してある文字を出す。ほかの端末で変えた分も、そのまま出る）
  const [draft, setDraft] = useState<string | null>(() => store.get<string>(key));
  const [busy, setBusy] = useState(false);
  const value = draft ?? saved;
  const changed = value.trim() !== saved;
  const id = `memo-${placeId ?? "list"}`;

  const type = (next: string) => {
    setDraft(next);
    if (next.trim() === saved) store.remove(key);
    else store.set(key, next);
  };
  const save = async () => {
    setBusy(true);
    try {
      await memos.write(placeId, value.trim());
      store.remove(key);
      setDraft(null);
      toast(t.saved);
    } catch (error) {
      toast(messageOf(error), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="memo">
      <label className="memo-label" htmlFor={id}>
        {t.memo.label}
        <span>{t.memo.onlyYou}</span>
      </label>
      <textarea id={id} className="input textarea" rows={2} value={value} onChange={(e) => type(e.target.value)} maxLength={2000} placeholder={placeId ? t.memo.placeHolder : t.memo.listHolder} />
      {changed && (
        <button type="button" className="btn btn-primary memo-save" disabled={busy} onClick={() => void save()}>
          {busy && <Spinner />}
          {t.memo.save}
        </button>
      )}
    </div>
  );
}

export function PlaceMemoEditor({ placeId }: { placeId: string }) {
  const memos = useMemos();
  return memos && <MemoEditor key={placeId} memos={memos} placeId={placeId} saved={memos.memoOf(placeId)} />;
}
