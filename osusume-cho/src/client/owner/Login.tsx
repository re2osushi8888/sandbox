import { useQuery } from "@tanstack/react-query";
import { type FormEvent, lazy, Suspense, useEffect, useState } from "react";
import type { AuthOptions } from "../../shared/types";
import { t, useErrorText } from "../i18n";
import { ApiFailure, authApi, messageOf } from "../lib/api";
import { leaveApp, setParams, useParams } from "../lib/nav";
import { authOptions } from "../lib/queries";
import { IconGoogle } from "../ui/icons";
import { LangButton } from "../ui/LangButton";
import { ErrorState, Spinner } from "../ui/parts";
import { IdField, PasswordField } from "./LoginFields";

// テスト用のボタン。開発サーバーだけで読み、ビルドには入らない
const TestLogin = import.meta.env.DEV ? lazy(() => import("./TestLogin")) : null;

/** /?login=… は、Google からもどったときの結果（src/worker/http/google.ts） */
export function Login({ onLogin }: { onLogin: () => void }) {
  const result = useParams().get("login");
  const { data: options, error: loadError, refetch } = useQuery(authOptions);
  const [shown] = useState(result);
  const message = shown !== null && Object.hasOwn(t.login.results, shown) ? t.login.results[shown as keyof typeof t.login.results] : null;

  // 結果は1回だけ見せる。読み込み直しても出続けないよう、URL からは外す
  useEffect(() => {
    if (result) setParams({ login: null });
  }, [result]);

  return (
    <main className="gate login">
      <LangButton className="lang-btn-corner" />
      <div className="gate-card">
        <h1>{t.appName}</h1>
        <p>{t.login.tagline}</p>
        {message && (
          <p className="login-message" role="alert">
            {message}
          </p>
        )}
        {loadError ? <ErrorState error={loadError} onRetry={() => void refetch()} /> : options ? <PasswordLogin options={options} onLogin={onLogin} /> : <Spinner label={t.loading} />}
        {TestLogin && options?.testLogin && (
          <Suspense fallback={null}>
            <TestLogin onLogin={onLogin} />
          </Suspense>
        )}
      </div>
    </main>
  );
}

/** 招待（/join/:token）で来た人の登録にも使う。onDead は、その間に招待が使えなくなったとき */
export function PasswordLogin({ options, onLogin, invitation, loginOnly = false, onGoogle }: { options: AuthOptions; onLogin: () => void; invitation?: { token: string; onDead: () => void; /** Google へは、URL でなく Cookie で持っていく */ hidden?: boolean }; loginOnly?: boolean; onGoogle?: () => void }) {
  // 招待された人には、ローカルの帳面は渡さない
  const claims = options.claims && !invitation && !loginOnly;
  // 招待で来たか、まだ誰も登録していなければ、登録から始める
  const [creating, setCreating] = useState(!!invitation || (!loginOnly && options.signup && claims));
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useErrorText();
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await (creating ? authApi.signup(id, password, invitation?.token) : authApi.login(id, password));
      onLogin();
    } catch (e) {
      setBusy(false);
      if (creating && invitation && e instanceof ApiFailure && e.kind === "not_found") invitation.onDead();
      else setError(messageOf(e));
    }
  };

  return (
    <>
      <form onSubmit={submit}>
        {creating && claims && <p className="login-note">{t.login.claim}</p>}
        <IdField id="login-id" value={id} onChange={setId} hint={creating} />
        {/* 登録とログインで欄を作り直し、端末のパスワード管理に正しく伝える */}
        <PasswordField key={String(creating)} id="login-password" label={t.login.password} value={password} onChange={setPassword} kind={creating ? "new" : "current"} />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="btn-col">
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || !id || !password}>
            {creating ? t.login.signup : t.login.login}
          </button>
          {options.google && (
            <a
              className="btn btn-plain btn-block"
              href={authApi.googleUrl(creating && !invitation?.hidden ? invitation?.token : undefined)}
              onClick={(e) => {
                onGoogle?.();
                if (!invitation?.hidden) return;
                e.preventDefault();
                const go = () => leaveApp(authApi.googleUrl());
                // 預けられなくても、アカウントのある人は入れる
                void authApi.holdInvitation(invitation.token).then(go, go);
              }}
            >
              <IconGoogle />
              {invitation && creating ? t.login.googleStart : t.login.google}
            </a>
          )}
        </div>
      </form>
      {!loginOnly && (options.signup || invitation) && (
        <button
          type="button"
          className="link-btn"
          onClick={() => {
            setCreating(!creating);
            setError("");
          }}
        >
          {creating ? t.login.haveId : t.login.firstTime}
        </button>
      )}
    </>
  );
}
