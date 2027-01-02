import { useQuery } from "@tanstack/react-query";
import { type FormEvent, lazy, Suspense, useState } from "react";
import { t } from "../i18n";
import { authApi, messageOf, ownerApi } from "../lib/api";
import { useBackToClose } from "../lib/nav";
import { authOptions } from "../lib/queries";
import { confirmAction, toast } from "../ui/feedback";
import { IconChevron, IconClose, IconGoogle, IconUser } from "../ui/icons";
import { LangButton } from "../ui/LangButton";
import { Sheet, useSheetClose } from "../ui/Sheet";
import { clearDrafts } from "./drafts";
import { IdField, PasswordField } from "./LoginFields";
import { useSession } from "./session";

const AiConnect = lazy(() => import("./AiConnect"));

export function Settings({ onTour }: { onTour: () => void }) {
  const { me, logout } = useSession();
  const close = useSheetClose();
  const [deleting, setDeleting] = useState(false);
  const [changing, setChanging] = useState(false);
  useBackToClose(changing, () => setChanging(false));
  const [connecting, setConnecting] = useState(false);
  useBackToClose(connecting, () => setConnecting(false));
  // 調べられなければ、つなぐボタンを出さないだけ
  const { data: options } = useQuery({ ...authOptions, enabled: !me.linked });

  const onLogout = async () => {
    if (!(await confirmAction(t.settings.logoutTitle, t.settings.logoutBody, t.settings.logout))) return;
    await logout().catch((error: unknown) => toast(messageOf(error), "error"));
  };

  return (
    <div className="page-scroll">
      <div className="settings-head">
        <h1 className="page-title">{t.settings.title}</h1>
        <LangButton />
        <button type="button" className="icon-btn" aria-label={t.close} onClick={close}>
          <IconClose />
        </button>
      </div>

      <div className="profile">
        <Avatar key={me.picture} name={me.name} picture={me.picture} />
        <span className="row-col">
          <span className="row-main row-wrap">{me.name || t.settings.noName}</span>
          <span className="row-sub row-wrap">{[me.loginId && `ID: ${me.loginId}`, me.email].filter(Boolean).join(t.separator) || t.settings.noId}</span>
        </span>
      </div>

      <section className="section" aria-labelledby="sec-name">
        <h2 id="sec-name" className="section-title">
          {t.settings.name}
        </h2>
        <p className="section-lead">{t.settings.nameLead(me.name)}</p>
        <NameForm key={me.name} />
      </section>

      <section className="section">
        <ul className="rows">
          <li>
            <button type="button" className="row" onClick={() => setConnecting(true)}>
              <span className="row-col">
                <span className="row-main">{t.ai.title}</span>
              </span>
              <IconChevron size={18} />
            </button>
          </li>
          <li>
            {/* 閉じると、地図の上で案内が始まる */}
            <button
              type="button"
              className="row"
              onClick={() => {
                onTour();
                close();
              }}
            >
              <span className="row-col">
                <span className="row-main">{t.tour.replay}</span>
              </span>
              <IconChevron size={18} />
            </button>
          </li>
        </ul>
      </section>

      <section className="section" aria-labelledby="sec-account">
        <h2 id="sec-account" className="section-title">
          {t.settings.account}
        </h2>
        <ul className="rows">
          <li>
            <button type="button" className="row" onClick={() => setChanging(true)}>
              <span className="row-col">
                <span className="row-main">{me.loginId ? t.settings.changePassword : t.settings.setPassword}</span>
                {!me.loginId && <span className="row-sub">{t.settings.setPasswordHint}</span>}
              </span>
              <IconChevron size={18} />
            </button>
          </li>
          {!me.linked && options?.google && (
            <li>
              <a className="row row-link" href="/api/auth/google">
                <IconGoogle />
                <span className="row-col">
                  <span className="row-main">{t.settings.linkGoogle}</span>
                  <span className="row-sub">{t.settings.linkGoogleHint}</span>
                </span>
                <IconChevron size={18} />
              </a>
            </li>
          )}
          <li>
            <button type="button" className="row" onClick={onLogout}>
              <span className="row-main">{t.settings.logout}</span>
            </button>
          </li>
          <li>
            <button type="button" className="row" onClick={() => setDeleting(true)}>
              <span className="row-main row-danger">{t.settings.delete}</span>
            </button>
          </li>
        </ul>
      </section>

      {connecting && (
        <Sheet label={t.ai.title} onClose={() => setConnecting(false)} className="small-sheet">
          <Suspense fallback={null}>
            <AiConnect />
          </Suspense>
        </Sheet>
      )}
      {changing && (
        <Sheet label={t.login.password} onClose={() => setChanging(false)} className="small-sheet">
          <PasswordBody />
        </Sheet>
      )}
      {deleting && (
        <Sheet label={t.settings.delete} onClose={() => setDeleting(false)} className="small-sheet">
          <DeleteBody />
        </Sheet>
      )}
    </div>
  );
}

function Avatar({ name, picture }: { name: string; picture: string | null }) {
  const [broken, setBroken] = useState(false);
  if (picture && !broken) return <img className="avatar" src={picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  return (
    <span className="avatar" aria-hidden="true">
      {[...name][0] ?? <IconUser size={24} />}
    </span>
  );
}

function NameForm() {
  const { me, setMe } = useSession();
  const [name, setName] = useState(me.name);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      setMe(await ownerApi.rename(name.trim()));
      toast(t.settings.nameSaved);
    } catch (error) {
      toast(messageOf(error), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="inline-form" onSubmit={submit}>
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t.settings.namePlaceholder} maxLength={20} aria-label={t.settings.name} enterKeyHint="done" autoComplete="nickname" />
      <button type="submit" className="btn btn-primary" disabled={busy || name.trim() === me.name}>
        {t.save}
      </button>
    </form>
  );
}

function PasswordBody() {
  const { me, setMe } = useSession();
  const close = useSheetClose();
  const [id, setId] = useState("");
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await authApi.setPassword(me.loginId ? { current, password } : { id, password });
      setMe(await ownerApi.me());
      toast(t.settings.passwordSaved);
      close();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <form className="sheet-body pad" onSubmit={submit}>
      <h2 className="sheet-title">{me.loginId ? t.settings.changePassword : t.settings.setPassword}</h2>
      <p className="sheet-lead">{t.settings.otherDevices}</p>
      {me.loginId ? (
        <>
          {/* 端末のパスワード管理が、どの ID の分か分かるようにする */}
          <input type="text" name="username" autoComplete="username" value={me.loginId} readOnly hidden />
          <PasswordField id="current-password" label={t.settings.currentPassword} value={current} onChange={setCurrent} kind="current" />
        </>
      ) : (
        <IdField id="new-id" value={id} onChange={setId} hint />
      )}
      <PasswordField id="new-password" label={me.loginId ? t.settings.newPassword : t.login.password} value={password} onChange={setPassword} kind="new" />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="btn-col">
        <button type="submit" className="btn btn-primary btn-block" disabled={busy || !password || (me.loginId ? !current : !id)}>
          {t.save}
        </button>
        <button type="button" className="btn btn-soft btn-block" onClick={close}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}

function DeleteBody() {
  const { leave } = useSession();
  const close = useSheetClose();
  const [typed, setTyped] = useState("");
  const confirmed = typed.trim().toLowerCase() === t.settings.deleteWord;
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!confirmed || busy) return;
    setBusy(true);
    try {
      await ownerApi.deleteMe();
      clearDrafts(); // 消えた場所の下書きを、次の人に見せない
      leave();
      toast(t.settings.deleted);
    } catch (error) {
      toast(messageOf(error), "error");
      setBusy(false);
    }
  };
  return (
    <form className="sheet-body pad" onSubmit={submit}>
      <h2 className="sheet-title">{t.settings.delete}</h2>
      <p className="sheet-lead">{t.settings.deleteBody}</p>
      <label className="field-label field-gap" htmlFor="delete-word">
        {t.settings.deletePrompt(t.settings.deleteWord)}
      </label>
      <input id="delete-word" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      <div className="btn-col">
        <button type="submit" className="btn btn-danger btn-block" disabled={!confirmed || busy}>
          {t.settings.deleteAll}
        </button>
        <button type="button" className="btn btn-soft btn-block" onClick={close}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
