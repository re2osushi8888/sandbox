import { useEffect, useState } from "react";
import type { BookResponse } from "../../shared/types";
import { BookSkeleton } from "../book/Book";
import { Home } from "../book/Home";
import { ApiFailure, friendApi, previewApi } from "../lib/api";
import { navigate } from "../lib/nav";
import { IconBack } from "../ui/icons";
import { ErrorState } from "../ui/parts";
import { NotFound } from "./NotFound";

type State = { kind: "loading" } | { kind: "ready"; book: BookResponse } | { kind: "error"; error: unknown };

function useBook(load: (signal: AbortSignal) => Promise<BookResponse>, key: string) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: "loading" });
    load(controller.signal).then(
      (book) => setState({ kind: "ready", book }),
      (error: unknown) => !controller.signal.aborted && setState({ kind: "error", error }),
    );
    return () => controller.abort();
    // key が変わったときだけ取り直す
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  return { state, retry: () => setAttempt((n) => n + 1) };
}

/** 友達が開く /b/:token */
export function FriendBook({ token }: { token: string }) {
  const api = friendApi(token);
  const { state, retry } = useBook(api.book, token);
  if (state.kind === "error" && state.error instanceof ApiFailure && state.error.kind === "not_found") return <NotFound />;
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
          {state.kind === "ready" && <Home {...state.book} photoUrl={api.photoUrl} />}
        </section>
      </main>
    </div>
  );
}

/** 自分用の「友達からの見え方」。友達リンクと同じ中身（/api/book） */
export function Preview() {
  const { state, retry } = useBook(previewApi.book, "preview");
  return (
    <div className="app app-plain">
      <div className="preview-bar">
        <button type="button" className="icon-btn" aria-label="もどる" onClick={() => (history.state?.pushed ? history.back() : navigate("/", { replace: true }))}>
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
