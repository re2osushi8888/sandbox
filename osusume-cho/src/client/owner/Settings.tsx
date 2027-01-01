import { type FormEvent, useEffect, useState } from "react";
import type { AuthOptions } from "../../shared/types";
import { authApi, messageOf, ownerApi } from "../lib/api";
import { confirmAction, toast } from "../ui/feedback";
import { IconChevron, IconGoogle } from "../ui/icons";
import { Sheet, useSheetClose } from "../ui/Sheet";
import { clearDrafts } from "./drafts";
import { IdField, PasswordField } from "./LoginFields";
import { useSession } from "./session";

export function Settings() {
  const { me, logout } = useSession();
  const [options, setOptions] = useState<AuthOptions | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [changing, setChanging] = useState(false);
  useEffect(() => {
    // 調べられなければ、つなぐボタンを出さないだけ
    if (!me.linked) authApi.options().then(setOptions, () => {});
  }, [me.linked]);

  const onLogout = async () => {
    if (!(await confirmAction("ログアウトしますか？", "場所やリンクはそのまま残ります。", "ログアウト"))) return;
    await logout().catch((error: unknown) => toast(messageOf(error), "error"));
  };

  return (
    <div className="page-scroll">
      <h1 className="page-title page-title-pad">設定</h1>

      <div className="profile">
        <Avatar key={me.picture} name={me.name} picture={me.picture} />
        <span className="row-col">
          <span className="row-main row-wrap">{me.name || "名前はまだありません"}</span>
          <span className="row-sub row-wrap">{[me.loginId && `ID: ${me.loginId}`, me.email].filter(Boolean).join("・") || "IDはまだありません"}</span>
        </span>
      </div>

      <section className="section" aria-labelledby="sec-name">
        <h2 id="sec-name" className="section-title">
          名前
        </h2>
        <p className="section-lead">友達が開く画面に「{me.name || "〇〇"}さんのおすすめ帳」と出ます。空にすると「おすすめ帳」だけになります。</p>
        <NameForm key={me.name} />
      </section>

      <section className="section" aria-labelledby="sec-account">
        <h2 id="sec-account" className="section-title">
          アカウント
        </h2>
        <ul className="rows">
          <li>
            <button type="button" className="row" onClick={() => setChanging(true)}>
              <span className="row-col">
                <span className="row-main">{me.loginId ? "パスワードを変える" : "IDとパスワードを決める"}</span>
                {!me.loginId && <span className="row-sub">次からこれでログインします</span>}
              </span>
              <IconChevron size={18} />
            </button>
          </li>
          {!me.linked && options?.google && (
            <li>
              <a className="row row-link" href="/api/auth/google">
                <IconGoogle />
                <span className="row-col">
                  <span className="row-main">Googleアカウントをつなぐ</span>
                  <span className="row-sub">いまの帳面が、そのままこのアカウントのものになります</span>
                </span>
                <IconChevron size={18} />
              </a>
            </li>
          )}
          <li>
            <button type="button" className="row" onClick={onLogout}>
              <span className="row-main">ログアウト</span>
            </button>
          </li>
          <li>
            <button type="button" className="row" onClick={() => setDeleting(true)}>
              <span className="row-main row-danger">アカウントを削除</span>
            </button>
          </li>
        </ul>
      </section>

      {changing && (
        <Sheet label="パスワード" onClose={() => setChanging(false)} className="small-sheet">
          <PasswordBody />
        </Sheet>
      )}
      {deleting && (
        <Sheet label="アカウントを削除" onClose={() => setDeleting(false)} className="small-sheet">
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
      {[...name][0] ?? "？"}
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
      toast("名前を保存しました");
    } catch (error) {
      toast(messageOf(error), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="inline-form" onSubmit={submit}>
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="名前やニックネーム" maxLength={20} aria-label="名前" enterKeyHint="done" autoComplete="nickname" />
      <button type="submit" className="btn btn-primary" disabled={busy || name.trim() === me.name}>
        保存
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
      toast("パスワードを保存しました");
      close();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <form className="sheet-body pad" onSubmit={submit}>
      <h2 className="sheet-title">{me.loginId ? "パスワードを変える" : "IDとパスワードを決める"}</h2>
      <p className="sheet-lead">ほかの端末は、ログアウトになります。</p>
      {me.loginId ? (
        <>
          {/* 端末のパスワード管理が、どの ID の分か分かるようにする */}
          <input type="text" name="username" autoComplete="username" value={me.loginId} readOnly hidden />
          <PasswordField id="current-password" label="いまのパスワード" value={current} onChange={setCurrent} kind="current" />
        </>
      ) : (
        <IdField id="new-id" value={id} onChange={setId} hint />
      )}
      <PasswordField id="new-password" label={me.loginId ? "新しいパスワード" : "パスワード"} value={password} onChange={setPassword} kind="new" />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="btn-col">
        <button type="submit" className="btn btn-primary btn-block" disabled={busy || !password || (me.loginId ? !current : !id)}>
          保存
        </button>
        <button type="button" className="btn btn-soft btn-block" onClick={close}>
          やめる
        </button>
      </div>
    </form>
  );
}

const CONFIRM_WORD = "削除";

function DeleteBody() {
  const { leave } = useSession();
  const close = useSheetClose();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (typed.trim() !== CONFIRM_WORD || busy) return;
    setBusy(true);
    try {
      await ownerApi.deleteMe();
      clearDrafts(); // 消えた場所の下書きを、次の人に見せない
      leave();
      toast("アカウントを削除しました");
    } catch (error) {
      toast(messageOf(error), "error");
      setBusy(false);
    }
  };
  return (
    <form className="sheet-body pad" onSubmit={submit}>
      <h2 className="sheet-title">アカウントを削除</h2>
      <p className="sheet-lead">行った場所、行きたい場所、写真、リスト、友達に送ったリンクが全部消えます。元には戻せません。</p>
      <label className="field-label field-gap" htmlFor="delete-word">
        消してよければ「{CONFIRM_WORD}」と入力してください
      </label>
      <input id="delete-word" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      <div className="btn-col">
        <button type="submit" className="btn btn-danger btn-block" disabled={typed.trim() !== CONFIRM_WORD || busy}>
          全部削除する
        </button>
        <button type="button" className="btn btn-soft btn-block" onClick={close}>
          やめる
        </button>
      </div>
    </form>
  );
}
