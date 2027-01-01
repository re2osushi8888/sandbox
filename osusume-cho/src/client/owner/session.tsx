import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Me } from "../../shared/types";
import { BookSkeleton } from "../book/Book";
import { ApiFailure, authApi, LOGIN_EVENT, ownerApi, OWNER_ONLY_MESSAGE } from "../lib/api";
import { store } from "../lib/device";
import { navigate } from "../lib/nav";
import { ErrorState } from "../ui/parts";
import { clearDrafts } from "./drafts";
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

const USER_KEY = "osusume:user";

/** この端末を別の人が使い始めたら、前の人の下書きを見せない */
function rememberUser(id: string) {
  const last = store.get<string>(USER_KEY);
  if (last !== null && last !== id) clearDrafts();
  store.set(USER_KEY, id);
}

type State = { kind: "loading" } | { kind: "login" } | { kind: "error"; error: unknown } | { kind: "ready"; me: Me };

/** ログインしていれば中身を、していなければログイン画面を出す */
export function SessionGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const load = useCallback(() => {
    setState({ kind: "loading" });
    ownerApi.me().then(
      (me) => {
        rememberUser(me.id);
        setState({ kind: "ready", me });
      },
      (error: unknown) => setState(error instanceof ApiFailure && error.kind === "login" ? { kind: "login" } : { kind: "error", error }),
    );
  }, []);
  useEffect(load, [load]);

  // 使っている途中でログインが切れたとき。入力中の下書きは残っている
  useEffect(() => {
    const onLogin = () => setState({ kind: "login" });
    window.addEventListener(LOGIN_EVENT, onLogin);
    return () => window.removeEventListener(LOGIN_EVENT, onLogin);
  }, []);

  const me = state.kind === "ready" ? state.me : null;
  const session = useMemo<Session | null>(() => {
    const leave = () => {
      navigate("/", { replace: true });
      setState({ kind: "login" });
    };
    return (
      me && {
        me,
        setMe: (next) => setState({ kind: "ready", me: next }),
        leave,
        logout: async () => {
          await authApi.logout();
          leave();
        },
      }
    );
  }, [me]);

  if (session) return <Ctx.Provider value={session}>{children}</Ctx.Provider>;
  if (state.kind === "login") return <Login onLogin={load} />;
  if (state.kind === "error") {
    if (state.error instanceof ApiFailure && state.error.kind === "owner_only") return <OwnerOnly />;
    return (
      <div className="gate">
        <ErrorState error={state.error} onRetry={load} />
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
        <h1>{OWNER_ONLY_MESSAGE}</h1>
        <p>
          この画面は持ち主だけが使えます。Mac で <code>mise run lan</code> を実行すると、鍵付きのURLが表示されます。
        </p>
      </div>
    </div>
  );
}
