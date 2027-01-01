import { useState } from "react";

// ログインと設定で使う、ID とパスワードの欄

export function IdField({ id, value, onChange, hint = false }: { id: string; value: string; onChange: (v: string) => void; hint?: boolean }) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        ID
      </label>
      <input id={id} name="username" className="input" value={value} onChange={(e) => onChange(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={30} enterKeyHint="next" />
      {hint && <p className="hint">半角の英数字で3文字以上</p>}
    </div>
  );
}

export function PasswordField({ id, label, value, onChange, kind }: { id: string; label: string; value: string; onChange: (v: string) => void; kind: "current" | "new" }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="pw">
        <input id={id} className="input" type={shown ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={`${kind}-password`} autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={200} enterKeyHint="go" />
        <button type="button" className="pw-show" onClick={() => setShown((s) => !s)} aria-label={shown ? "パスワードを隠す" : "パスワードを見る"}>
          {shown ? "隠す" : "見る"}
        </button>
      </div>
      {kind === "new" && <p className="hint">8文字以上</p>}
    </div>
  );
}
