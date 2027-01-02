import { useQuery } from "@tanstack/react-query";
import { Book, BookSkeleton } from "../book/Book";
import { CopyFrom } from "../book/CopyToWant";
import { MemoProvider } from "../book/Memos";
import { ListMemo, OrphanMemos, RemoveSaved, useSavedMemos } from "../book/SavedParts";
import { t } from "../i18n";
import { ApiFailure, messageOf, ownerApi, type PhotoSize } from "../lib/api";
import { closeParams, useCloseStale } from "../lib/nav";
import { savedListOptions } from "../lib/queries";
import { IconBack } from "../ui/icons";
import { confirmAction, toast } from "../ui/feedback";
import { ErrorState } from "../ui/parts";
import { useSession } from "./session";

/** 「友達」タブから開く、保存したリスト（URL の sv）。中身は送った人のいまのリストから。止められていれば、自分のメモだけ */
export function SavedList({ listId }: { listId: string }) {
  const { me } = useSession();
  const query = useQuery(savedListOptions(me.id, listId));
  const data = query.data;
  const memos = useSavedMemos(me.id, listId, data);
  const close = () => closeParams({ sv: null, sel: null, sh: null, p: null });
  // 保存していないリストを指した URL（ほかの端末で外した）は閉じる
  useCloseStale(query.error instanceof ApiFailure && query.error.kind === "not_found", { sv: null });

  const list = data?.book?.lists[0];
  const total = data ? data.placeMemos.length + (data.memo ? 1 : 0) : 0;

  if (!data || !memos) {
    return query.error ? (
      <div className="page-scroll">
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    ) : (
      <BookSkeleton />
    );
  }

  const remove = <RemoveSaved userId={me.id} listId={listId} memos={total} onRemoved={close} />;

  if (!data.book || !list) {
    return (
      <div className="page-scroll">
        <div className="sub-head">
          <button type="button" className="icon-btn" aria-label={t.back} onClick={close}>
            <IconBack />
          </button>
          <h1 className="sub-title">{t.savedList.title}</h1>
        </div>
        <div className="saved-gone">
          <p className="saved-gone-lead">{t.savedList.gone}</p>
          {data.memo && <ListMemoText memo={data.memo} onDelete={() => memos.write(null, "")} />}
          <OrphanMemos memos={memos} items={data.placeMemos} />
          {total === 0 && <p className="muted-pad">{t.savedList.noMemos}</p>}
          {remove}
        </div>
      </div>
    );
  }

  const shown = new Set(data.book.places.map((p) => p.id));
  const orphans = data.placeMemos.filter((m) => !shown.has(m.placeId));
  return (
    <MemoProvider memos={memos}>
      <CopyFrom saved={{ userId: me.id, listId, copiedIds: data.copiedIds }}>
        <Book
          {...data.book}
          only={list}
          photoUrl={(id: string, size?: PhotoSize) => ownerApi.savedPhotoUrl(listId, id, size)}
          onBack={close}
          before={<ListMemo memos={memos} saved={data.memo} />}
          after={
            <>
              {orphans.length > 0 && <h2 className="memo-heading">{t.memo.orphans}</h2>}
              <OrphanMemos memos={memos} items={orphans} />
              {remove}
            </>
          }
        />
      </CopyFrom>
    </MemoProvider>
  );
}

function ListMemoText({ memo, onDelete }: { memo: string; onDelete: () => Promise<void> }) {
  const remove = async () => {
    if (!(await confirmAction(t.memo.deleteListTitle, t.cannotUndo, t.memo.delete, true))) return;
    await onDelete().catch((error) => toast(messageOf(error), "error"));
  };
  return (
    <div className="memo">
      <p className="memo-name">{t.memo.label}</p>
      <p className="memo-text">{memo}</p>
      <button type="button" className="text-btn" onClick={() => void remove()}>
        {t.memo.delete}
      </button>
    </div>
  );
}
