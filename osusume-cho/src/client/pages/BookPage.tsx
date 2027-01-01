import { useQuery } from "@tanstack/react-query";
import type { BookResponse } from "../../shared/types";
import { BookSkeleton } from "../book/Book";
import { CopyFrom } from "../book/CopyToWant";
import { Home } from "../book/Home";
import { ApiFailure, friendApi, previewApi } from "../lib/api";
import { goBack } from "../lib/nav";
import { friendBookOptions, previewOptions } from "../lib/queries";
import { IconBack } from "../ui/icons";
import { ErrorState } from "../ui/parts";
import { NotFound } from "./NotFound";

type State = { kind: "loading" } | { kind: "ready"; book: BookResponse } | { kind: "error"; error: unknown };

/** 取り直しに失敗しても、できている内容は残す（読み込み中・失敗の画面は、最初の1回だけ） */
function toState(query: { data?: BookResponse; error: unknown }): State {
  return query.data ? { kind: "ready", book: query.data } : query.error ? { kind: "error", error: query.error } : { kind: "loading" };
}

/** 友達が開く /b/:token */
export function FriendBook({ token }: { token: string }) {
  const api = friendApi(token);
  const query = useQuery(friendBookOptions(token));
  const state = toState(query);
  const retry = () => void query.refetch();
  // 止めたリンクは、戻ってきたときの取り直しで 404 になる。開いていた内容は残さず、見つからない画面にする
  if (query.error instanceof ApiFailure && query.error.kind === "not_found") return <NotFound />;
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
          {state.kind === "ready" && (
            <CopyFrom token={token}>
              <Home {...state.book} photoUrl={api.photoUrl} />
            </CopyFrom>
          )}
        </section>
      </main>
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
      <div className="preview-bar">
        <button type="button" className="icon-btn" aria-label="もどる" onClick={() => goBack()}>
          <IconBack />
        </button>
        <span>友達からの見え方</span>
      </div>
      <main className="panels">
        <section className="panel" data-active="true">
          {state.kind === "loading" && <BookSkeleton />}
          {state.kind === "error" && (
            <div className="page-scroll">
              <ErrorState error={state.error} onRetry={retry} />
            </div>
          )}
          {state.kind === "ready" && <Home {...state.book} photoUrl={previewApi.photoUrl} />}
        </section>
      </main>
    </div>
  );
}
