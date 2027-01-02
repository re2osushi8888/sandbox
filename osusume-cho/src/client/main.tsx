import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { applyLang, firstLang, useLang } from "./i18n";
import { useViewportVars } from "./lib/device";
import { later } from "./lib/later";
import { usePath } from "./lib/nav";
import { persistOptions, queryClient } from "./lib/queryClient";
import { FriendBook, Preview } from "./pages/BookPage";
import { NotFound } from "./pages/NotFound";
import { SharedListPage } from "./pages/SharedListPage";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { FeedbackHost } from "./ui/feedback";
import "./styles.css";

// 送られた人が最初に開くのはリストのリンク。その画面は最初の JS に入れ、ほかは開くときに読む
const OwnerApp = later(() => import("./owner/OwnerApp").then((m) => m.OwnerApp));
const QuestionPage = later(() => import("./pages/Question").then((m) => m.QuestionPage));
const Join = later(() => import("./pages/Join").then((m) => m.Join));

/** 壊れた % の並び（%E0%A4%A など）は、デコードできない。そのリンクは存在しないものとして扱う */
function decodeToken(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function Router() {
  useLang(); // 言語が替わったら、ここから全部を描き直す（入力の途中の state は残る）
  useViewportVars();
  const path = usePath();
  const token = /^\/(b|l|q|join)\/([^/]+)\/?$/.exec(path);
  const decoded = token ? decodeToken(token[2]!) : null;
  let page;
  if (path === "/" || path === "") page = <OwnerApp />;
  else if (path === "/preview") page = <Preview />;
  else if (token?.[1] === "b" && decoded !== null) page = <FriendBook key={token[2]} token={decoded} />;
  else if (token?.[1] === "l" && decoded !== null) page = <SharedListPage key={token[2]} token={decoded} />;
  else if (token?.[1] === "q" && decoded !== null) page = <QuestionPage key={token[2]} token={decoded} />;
  else if (token?.[1] === "join" && decoded !== null) page = <Join key={token[2]} token={decoded} />;
  else page = <NotFound />;
  return (
    <>
      <ErrorBoundary>
        <Suspense fallback={null}>{page}</Suspense>
      </ErrorBoundary>
      <FeedbackHost />
    </>
  );
}

// 開発サーバーが全体を読み込み直したとき、同じ要素に2回目の createRoot をしない
const container = document.getElementById("root")! as HTMLElement & { _root?: ReturnType<typeof createRoot> };
const render = () =>
  (container._root ??= createRoot(container)).render(
    <StrictMode>
      <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
        <Router />
      </PersistQueryClientProvider>
    </StrictMode>,
  );

// 開いた画面の部品は、描き始めるのを待たずに読み始める
if (location.pathname === "/") OwnerApp.preload();

// 日本語は待たずに出す。英語は、文言が届いてから出す（日本語の画面を一瞬見せない）。届かなければ日本語で出す
if (firstLang() === "ja") render();
else void applyLang("en").catch(() => undefined).then(render);
