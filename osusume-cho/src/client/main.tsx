import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { useViewportVars } from "./lib/device";
import { usePath } from "./lib/nav";
import { persistOptions, queryClient } from "./lib/queryClient";
import { FriendBook, Preview } from "./pages/BookPage";
import { NotFound } from "./pages/NotFound";
import { QuestionPage } from "./pages/Question";
import { OwnerApp } from "./owner/OwnerApp";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { FeedbackHost } from "./ui/feedback";
import "./styles.css";

/** 壊れた % の並び（%E0%A4%A など）は、デコードできない。そのリンクは存在しないものとして扱う */
function decodeToken(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function Router() {
  useViewportVars();
  const path = usePath();
  const token = /^\/(b|q)\/([^/]+)\/?$/.exec(path);
  const decoded = token ? decodeToken(token[2]!) : null;
  let page;
  if (path === "/" || path === "") page = <OwnerApp />;
  else if (path === "/preview") page = <Preview />;
  else if (token?.[1] === "b" && decoded !== null) page = <FriendBook key={token[2]} token={decoded} />;
  else if (token?.[1] === "q" && decoded !== null) page = <QuestionPage key={token[2]} token={decoded} />;
  else page = <NotFound />;
  return (
    <>
      <ErrorBoundary>{page}</ErrorBoundary>
      <FeedbackHost />
    </>
  );
}

// 開発サーバーが全体を読み込み直したとき、同じ要素に2回目の createRoot をしない
const container = document.getElementById("root")! as HTMLElement & { _root?: ReturnType<typeof createRoot> };
(container._root ??= createRoot(container)).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      <Router />
    </PersistQueryClientProvider>
  </StrictMode>,
);
