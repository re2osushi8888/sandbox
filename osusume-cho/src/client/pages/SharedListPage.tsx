import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Book, BookSkeleton } from "../book/Book";
import { CopyFrom } from "../book/CopyToWant";
import { MemoProvider } from "../book/Memos";
import { ListMemo, OrphanMemos, RemoveSaved, useSavedMemos } from "../book/SavedParts";
import { t } from "../i18n";
import { ApiFailure, friendApi, messageOf, ownerApi } from "../lib/api";
import { goBack, navigate, useCanGoBack } from "../lib/nav";
import { inviteIn } from "../lib/invite";
import { later, whenIdle } from "../lib/later";
import { useForgetFirstBook } from "../lib/first";
import { wipeOwnerCache } from "../lib/persist";
import { authOptions, copiesOptions, heldInviteOptions, listBookOptions, savedListOptions, viewerOptions } from "../lib/queries";
import { persister, storage } from "../lib/queryClient";
import { clearReturn, peekReturn, rememberReturn } from "../lib/returnPath";
import { toast } from "../ui/feedback";
import { IconCheck } from "../ui/icons";
import { LangButton } from "../ui/LangButton";
import { ErrorState, Spinner } from "../ui/parts";
import { Sheet, useSheetClose } from "../ui/Sheet";
import { TabBar } from "../ui/TabBar";
import { NotFound } from "./NotFound";

// ログインの欄は、保存を押した人だけが使う
const PasswordLogin = later(() => import("../owner/Login").then((m) => m.PasswordLogin));

/** 送られた人が開く /l/:token。そのリストだけが見える。「友達」タブには並ばない */
export function SharedListPage({ token }: { token: string }) {
  const query = useQuery(listBookOptions(token));
  const book = query.data;
  const list = book?.lists[0];
  const canGoBack = useCanGoBack();
  useForgetFirstBook();
  // 自分の帳面がある人には、下のバーと「＋ 行きたい」を出す
  const member = useQuery(copiesOptions(token, "l")).data?.canCopy === true;
  const client = useQueryClient();
  const { viewer, viewerPending, save, saving, login, setLogin } = useSaving(token);
  const userId = viewer?.userId ?? null;
  const detail = useQuery({ ...savedListOptions(userId ?? "", list?.id ?? ""), enabled: !!viewer?.saved && !!userId && !!list }).data;
  const saved = viewer?.saved ? detail : undefined;
  const memos = useSavedMemos(userId, list?.id, saved);
  const shown = new Set(book?.places.map((p) => p.id));
  const orphans = saved?.placeMemos.filter((m) => !shown.has(m.placeId)) ?? [];

  // 見ている人が分かる前から、ボタンを置いておく（あとから一覧がずれないように）
  const before = (viewer ? !viewer.own : viewerPending) && (
    <div className="saved-head">
      {viewer?.saved ? (
        <p className="saved-done">
          <IconCheck size={16} />
          {t.savedList.done}
        </p>
      ) : (
        <button type="button" className="btn btn-primary btn-block" disabled={saving || !viewer} onClick={() => (userId ? void save() : setLogin(true))}>
          {saving && <Spinner />}
          {t.savedList.save}
        </button>
      )}
      {memos && saved && <ListMemo memos={memos} saved={saved.memo} />}
    </div>
  );
  const after = memos && saved && list && userId && (
    <>
      {orphans.length > 0 && <h2 className="memo-heading">{t.memo.orphans}</h2>}
      <OrphanMemos memos={memos} items={orphans} />
      <RemoveSaved userId={userId} listId={list.id} memos={saved.placeMemos.length + (saved.memo ? 1 : 0)} onRemoved={() => void client.invalidateQueries({ queryKey: viewerOptions(token).queryKey })} />
    </>
  );

  const title = list && (book.ownerName ? `${list.name} | ${t.bookTitle(book.ownerName)}` : list.name);
  useEffect(() => {
    if (!title) return;
    const before = document.title;
    document.title = title;
    return () => void (document.title = before);
  }, [title]);

  // 止めたリンクは、戻ってきたときの取り直しで 404 になる。開いていた内容は残さず、見つからない画面にする
  if (query.error instanceof ApiFailure && query.error.kind === "not_found") return <NotFound />;
  return (
    <div className="app app-plain">
      <main className="panels">
        <section className="panel" data-active="true">
          {!book || !list ? (
            query.error ? (
              <div className="page-scroll">
                <ErrorState error={query.error} onRetry={() => void query.refetch()} />
              </div>
            ) : (
              <BookSkeleton />
            )
          ) : (
            <MemoProvider memos={memos}>
              <CopyFrom token={token} kind="l">
                <Book {...book} only={list} photoUrl={friendApi(token, "l").photoUrl} before={before} after={after} trailing={<LangButton />} onBack={canGoBack ? () => goBack() : undefined} />
              </CopyFrom>
            </MemoProvider>
          )}
        </section>
      </main>
      {login && <LoginToSave token={token} onClose={() => setLogin(false)} onLogin={save} />}
      {member && <TabBar onHome={() => navigate("/")} onAdd={() => navigate("/?f=new")} onFriends={() => navigate("/?tab=friends")} />}
    </div>
  );
}

/** 保存と、そのためのログイン。Google から戻ってきたときは、もう一度押さなくても保存する */
function useSaving(token: string) {
  const client = useQueryClient();
  const { data: viewer, isPending: viewerPending } = useQuery(viewerOptions(token));
  const [login, setLogin] = useState(false);
  // ログインしていない人は保存を押すかもしれない。手が空いたら、欄を読んでおく
  const guest = viewer !== undefined && !viewer.userId;
  useEffect(() => (guest ? whenIdle(PasswordLogin.preload, 3000) : undefined), [guest]);
  const { mutateAsync, isPending: saving } = useMutation({
    mutationFn: () => ownerApi.saveList(token),
    onSuccess: () => toast(t.savedList.savedToast),
    onError: (error) => toast(messageOf(error), "error"),
    onSettled: () => client.invalidateQueries({ predicate: (q) => q.queryKey[0] === "viewer" || q.queryKey[0] === "copies" }),
  });
  // 失敗は onError で知らせるので、ここでは投げない
  const save = useCallback(() => mutateAsync().then(() => undefined, () => undefined), [mutateAsync]);

  const userId = viewer?.userId;
  const own = viewer?.own;
  useEffect(() => {
    if (!userId || peekReturn() !== location.pathname) return;
    clearReturn();
    if (!own) void save();
  }, [userId, own, save]);

  return { viewer, viewerPending, save, saving, login, setLogin };
}

/** ログインしていない人が保存を押したとき。この画面のまま ID でログインする（URL は変わらない）。登録はできない */
function LoginToSave({ token, onClose, onLogin }: { token: string; onClose: () => void; onLogin: () => Promise<void> }) {
  return (
    <Sheet label={t.savedList.save} onClose={onClose} className="small-sheet">
      <LoginBody token={token} onLogin={onLogin} />
    </Sheet>
  );
}

function LoginBody({ token, onLogin }: { token: string; onLogin: () => Promise<void> }) {
  // 送った人が招待を付けていれば、まだ使えるあいだは登録から始める
  const [invite] = useState(() => inviteIn(location.hash));
  const held = useQuery({ ...heldInviteOptions(invite ?? ""), enabled: invite !== null });
  const live = invite !== null && held.data?.loggedIn === false;
  const checking = invite !== null && held.isPending;
  const client = useQueryClient();
  const close = useSheetClose();
  const options = useQuery(authOptions);
  return (
    <div className="sheet-body pad">
      <h2 className="sheet-title">{t.savedList.save}</h2>
      <p className="sheet-lead">{live ? t.savedList.invitedLead : t.savedList.loginLead}</p>
      {options.data && !checking ? (
        <Suspense fallback={<Spinner label={t.loading} />}>
          <PasswordLogin
            options={options.data}
            loginOnly={!live}
            invitation={live ? { token: invite, hidden: true, onDead: () => void held.refetch() } : undefined}
            onGoogle={() => rememberReturn(`/l/${token}`)}
            onLogin={() => {
              // この端末に前の人の内容が残っていれば、見せる前に消す
              wipeOwnerCache(client, persister, storage);
              close();
              void onLogin();
            }}
          />
        </Suspense>
      ) : options.error ? (
        <ErrorState error={options.error} onRetry={() => void options.refetch()} />
      ) : (
        <Spinner label={t.loading} />
      )}
      {!live && !checking && <p className="saved-invite">{t.savedList.needInvite}</p>}
    </div>
  );
}
