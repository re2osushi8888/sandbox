import { useQuery, useQueryClient } from "@tanstack/react-query";
import { t } from "../i18n";
import { ApiFailure } from "../lib/api";
import { navigate } from "../lib/nav";
import { wipeOwnerCache } from "../lib/persist";
import { authOptions, joinOptions } from "../lib/queries";
import { persister, storage } from "../lib/queryClient";
import { PasswordLogin } from "../owner/Login";
import { LangButton } from "../ui/LangButton";
import { ErrorState, Spinner } from "../ui/parts";
import { NotFound } from "./NotFound";

/** /join/:token。招待された人が、登録して自分の帳面を作る */
export function Join({ token }: { token: string }) {
  const client = useQueryClient();
  const join = useQuery(joinOptions(token));
  const options = useQuery(authOptions);
  const error = join.error ?? options.error;

  // 入力の途中で使えなくなったときも、ここに替わる
  if (join.error instanceof ApiFailure && join.error.kind === "not_found") {
    return (
      <>
        <LangButton className="lang-btn-corner" />
        <NotFound title={t.join.dead} />
      </>
    );
  }

  const enter = () => {
    // この端末に前の人の内容が残っていれば、見せる前に消す
    wipeOwnerCache(client, persister, storage);
    navigate("/", { replace: true });
  };

  return (
    <main className="gate login">
      <LangButton className="lang-btn-corner" />
      <div className="gate-card">
        <h1>{t.appName}</h1>
        {join.data?.loggedIn ? (
          <>
            <p>{t.join.loggedIn}</p>
            <div className="btn-col">
              <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => navigate("/", { replace: true })}>
                {t.join.openBook}
              </button>
            </div>
          </>
        ) : join.data && options.data ? (
          <>
            <p>{t.join.from(join.data.from)}</p>
            <p>{t.login.tagline}</p>
            <PasswordLogin options={options.data} onLogin={enter} invitation={{ token, onDead: () => void join.refetch() }} />
          </>
        ) : error ? (
          <ErrorState
            error={error}
            onRetry={() => {
              void join.refetch();
              void options.refetch();
            }}
          />
        ) : (
          <Spinner label={t.loading} />
        )}
      </div>
    </main>
  );
}
