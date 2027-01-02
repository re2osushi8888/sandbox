import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Me } from "../../shared/types";
import { t } from "../i18n";
import { BookSkeleton } from "../book/Book";
import { ApiFailure, authApi, LOGIN_EVENT } from "../lib/api";
import { navigate } from "../lib/nav";
import { peekReturn } from "../lib/returnPath";
import { isUserSwitch, WIPED_KEY, wipeOwnerCache } from "../lib/persist";
import { persister, storage } from "../lib/queryClient";
import { meOptions, setOwnMe } from "../lib/queries";
import { ErrorState } from "../ui/parts";
import { Login } from "./Login";

interface Session {
  me: Me;
  setMe: (me: Me) => void;
  logout: () => Promise<void>;
  /** 退会したあと。画面をログインにもどす */
  leave: () => void;
}

const Ctx = createContext<Session | null>(null);
export const useSession = () => useContext(Ctx)!;

const isLoginFailure = (error: unknown) => error instanceof ApiFailure && error.kind === "login";

/** ログインしていれば中身を、していなければログイン画面を出す */
export function SessionGate({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [loggedOut, setLoggedOut] = useState(false);
  /** 別の人に替わったら増やして、中身を作り直す（開いていたシートや入力を持ち越さない） */
  const [generation, setGeneration] = useState(0);

  /** 前の人の内容を、メモリと端末から消してから、ログイン画面にする */
  const toLogin = useCallback(() => {
    wipeOwnerCache(client, persister, storage);
    setLoggedOut(true);
  }, [client]);

  // 使っている途中でログインが切れたとき（取得が複数同時に 401 になっても、画面の切り替えは1回）。入力中の下書きは残っている
  useEffect(() => {
    // 別のタブでログアウト・別の人のログインがあったとき。内容は queryClient.ts が消すので、画面だけ替える
    const onStorage = (e: StorageEvent) => {
      if (e.key === WIPED_KEY) setLoggedOut(true);
      else if (isUserSwitch(e)) {
        setLoggedOut(false);
        setGeneration((n) => n + 1);
      }
    };
    window.addEventListener(LOGIN_EVENT, toLogin);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(LOGIN_EVENT, toLogin);
      window.removeEventListener("storage", onStorage);
    };
  }, [toLogin]);

  if (loggedOut) return <Login onLogin={() => setLoggedOut(false)} />;
  return <Authed key={generation} onLeave={toLogin}>{children}</Authed>;
}

function Authed({ children, onLeave }: { children: ReactNode; onLeave: () => void }) {
  const client = useQueryClient();
  const query = useQuery(meOptions);
  const me = query.data;

  const session = useMemo<Session | null>(() => {
    const leave = () => {
      navigate("/", { replace: true });
      onLeave();
    };
    return (
      me ? {
        me,
        setMe: (next) => setOwnMe(client, next),
        leave,
        logout: async () => {
          await authApi.logout();
          leave();
        },
      } : null
    );
  }, [me, client, onLeave]);

  // Google でログインして戻ってきたら、さっきまで見ていたリストへ（そこで保存する）
  const loggedIn = me !== undefined;
  useEffect(() => {
    const back = loggedIn ? peekReturn() : null;
    if (back) navigate(back, { replace: true });
  }, [loggedIn]);

  // この端末はもう持ち主のものではないと言われたら、残っていた内容も出さない
  if (query.error instanceof ApiFailure && query.error.kind === "owner_only") return <OwnerOnly />;
  if (session) return <Ctx.Provider value={session}>{children}</Ctx.Provider>;
  // ログインが切れたとき（LOGIN_EVENT でログイン画面に替わる）は、エラーを見せない
  if (query.error && !isLoginFailure(query.error)) {
    return (
      <div className="gate">
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }
  return (
    <div className="app">
      <main className="panels">
        <BookSkeleton />
      </main>
    </div>
  );
}

function OwnerOnly() {
  return (
    <div className="gate">
      <div className="gate-card">
        <div className="gate-emoji" aria-hidden="true">
          🔑
        </div>
        <h1>{t.errors.ownerOnly}</h1>
        <p>
          {t.errors.ownerOnlyBody[0]}
          <code>mise run lan</code>
          {t.errors.ownerOnlyBody[1]}
        </p>
      </div>
    </div>
  );
}
