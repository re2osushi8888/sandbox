import { type FormEvent, useEffect, useState } from "react";
import type { AuthOptions } from "../../shared/types";
import { authApi, messageOf } from "../lib/api";
import { setParams, useParams } from "../lib/nav";
import { IconGoogle } from "../ui/icons";
import { ErrorState, Spinner } from "../ui/parts";
import { IdField, PasswordField } from "./LoginFields";

const MESSAGES: Record<string, string> = {
  cancelled: "ログインをやめました。",
  failed: "ログインできませんでした。もう一度試してください。",
  closed: "いまは新しく登録できません。",
  unavailable: "このアドレスでは Google ログインを使えません。",
};

/** /?login=… は、Google からもどったときの結果（auth-google.ts） */
export function Login({ onLogin }: { onLogin: () => void }) {
  const result = useParams().get("login");
  const [options, setOptions] = useState<AuthOptions | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [message] = useState((result && MESSAGES[result]) ?? "");

  const load = () => {
    setLoadError(null);
    authApi.options().then(setOptions, setLoadError);
  };
  useEffect(load, []);
  // 結果は1回だけ見せる。読み込み直しても出続けないよう、URL からは外す
  useEffect(() => {
    if (result) setParams({ login: null });
  }, [result]);

  return (
    <main className="gate login">
      <div className="gate-card">
        <h1>おすすめ帳</h1>
        <p>行ってよかった場所を、友達にだけ教える小さな帳面。</p>
        {message && (
          <p className="login-message" role="alert">
            {message}
          </p>
        )}
        {loadError ? <ErrorState error={loadError} onRetry={load} /> : options ? <PasswordLogin options={options} onLogin={onLogin} /> : <Spinner label="読み込み中" />}
      </div>
    </main>
  );
}

function PasswordLogin({ options, onLogin }: { options: AuthOptions; onLogin: () => void }) {
  // まだ誰も登録していなければ、登録から始める
  const [creating, setCreating] = useState(options.signup && options.claims);
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await (creating ? authApi.signup(id, password) : authApi.login(id, password));
      onLogin();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };

  return (
    <>
      <form onSubmit={submit}>
        {creating && options.claims && <p className="login-note">IDとパスワードを決めてください。いままでの場所やリストは、そのまま使えます。</p>}
        <IdField id="login-id" value={id} onChange={setId} hint={creating} />
        {/* 登録とログインで欄を作り直し、端末のパスワード管理に正しく伝える */}
        <PasswordField key={String(creating)} id="login-password" label="パスワード" value={password} onChange={setPassword} kind={creating ? "new" : "current"} />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="btn-col">
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || !id || !password}>
            {creating ? "登録して始める" : "ログイン"}
          </button>
          {options.google && (
            <a className="btn btn-plain btn-block" href="/api/auth/google">
              <IconGoogle />
              Googleでログイン
            </a>
          )}
        </div>
      </form>
      {options.signup && (
        <button
          type="button"
          className="link-btn"
          onClick={() => {
            setCreating(!creating);
            setError("");
          }}
        >
          {creating ? "もうIDを持っている" : "はじめて使う"}
        </button>
      )}
    </>
  );
}
