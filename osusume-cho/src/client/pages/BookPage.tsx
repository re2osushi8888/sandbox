import { useQuery } from "@tanstack/react-query";
import type { BookResponse } from "../../shared/types";
import { t } from "../i18n";
import { Book, BookSkeleton } from "../book/Book";
import { CopyFrom } from "../book/CopyToWant";
import { ApiFailure, friendApi, previewApi } from "../lib/api";
import { useForgetFirstBook } from "../lib/first";
import { goBack, navigate, useCanGoBack, useParams } from "../lib/nav";
import { copiesOptions, friendBookOptions, previewOptions, receiveOptions } from "../lib/queries";
import { IconBack } from "../ui/icons";
import { LangButton } from "../ui/LangButton";
import { ErrorState } from "../ui/parts";
import { TabBar } from "../ui/TabBar";
import { NotFound } from "./NotFound";

type State = { kind: "loading" } | { kind: "ready"; book: BookResponse } | { kind: "error"; error: unknown };

/** 取り直しに失敗しても、できている内容は残す（読み込み中・失敗の画面は、最初の1回だけ） */
function toState(query: { data?: BookResponse; error: unknown }): State {
  return query.data ? { kind: "ready", book: query.data } : query.error ? { kind: "error", error: query.error } : { kind: "loading" };
}

/** ログインしている人が、自分のものでないリンクを開いたら、「友達」タブに並ぶよう覚える。画面には何も出さない */
function Remember({ token }: { token: string }) {
  const { data } = useQuery(copiesOptions(token));
  useQuery({ ...receiveOptions(token), enabled: data?.canCopy === true });
  return null;
}

/** 友達が開く /b/:token。アプリの「友達」タブから来たとき（?from=friends）は、開き直したあとでももどれる */
export function FriendBook({ token }: { token: string }) {
  const api = friendApi(token);
  const fromApp = useParams().get("from") === "friends";
  const query = useQuery(friendBookOptions(token));
  const state = toState(query);
  const retry = () => void query.refetch();
  const canGoBack = useCanGoBack();
  useForgetFirstBook();
  const back = fromApp || canGoBack ? () => goBack(fromApp ? "/?tab=friends" : "/") : undefined;
  // 自分の帳面がある人には、アプリの中と同じ下のバーを出す
  const member = useQuery(copiesOptions(token)).data?.canCopy === true;
  // 止めたリンクは、戻ってきたときの取り直しで 404 になる。開いていた内容は残さず、見つからない画面にする
  if (query.error instanceof ApiFailure && query.error.kind === "not_found")
    return (
      <>
        <NotFound />
        {back && (
          <div className="mtop">
            <div className="mtitle">
              <button type="button" className="icon-btn" aria-label={t.back} onClick={back}>
                <IconBack />
              </button>
              <span className="mtitle-text">{t.nav.friends}</span>
            </div>
          </div>
        )}
      </>
    );
  return (
    <div className="app app-plain">
      {state.kind === "ready" && <Remember token={token} />}
      <main className="panels">
        <section className="panel" data-active="true">
          {state.kind === "loading" && <BookSkeleton />}
          {state.kind === "error" && (
            <div className="page-scroll">
              <ErrorState error={state.error} onRetry={retry} />
            </div>
          )}
          {state.kind === "ready" && (
            <CopyFrom token={token}>
              <Book {...state.book} photoUrl={api.photoUrl} trailing={<LangButton />} onBack={back} />
            </CopyFrom>
          )}
        </section>
      </main>
      {member && <TabBar active="friends" onHome={() => navigate("/")} onAdd={() => navigate("/?f=new")} onFriends={() => navigate("/?tab=friends")} />}
    </div>
  );
}

/** 自分用の「友達からの見え方」。友達リンクと同じ中身（/api/book） */
export function Preview() {
  const query = useQuery(previewOptions);
  const state = toState(query);
  const retry = () => void query.refetch();
  return (
    <div className="app app-plain">
      <main className="panels">
        <section className="panel" data-active="true">
          {state.kind === "loading" && <BookSkeleton />}
          {state.kind === "error" && (
            <div className="page-scroll">
              <ErrorState error={state.error} onRetry={retry} />
            </div>
          )}
          {state.kind === "ready" && <Book {...state.book} title={t.home.previewTitle} photoUrl={previewApi.photoUrl} onBack={() => goBack()} />}
        </section>
      </main>
    </div>
  );
}
