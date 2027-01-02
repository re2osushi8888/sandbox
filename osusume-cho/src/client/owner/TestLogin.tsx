import { useState } from "react";
import { currentLang } from "../i18n";
import { testLoginText } from "../i18n/testLogin";
import { messageOf, testLogin } from "../lib/api";
import "./TestLogin.css";

export default function TestLogin({ onLogin }: { onLogin: () => void }) {
  const text = testLoginText[currentLang()];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const enter = async (user: number) => {
    setBusy(true);
    setError("");
    try {
      await testLogin(user);
      onLogin();
    } catch (e) {
      setBusy(false);
      setError(messageOf(e));
    }
  };

  return (
    <section className="testlogin" aria-label={text.title}>
      <div className="testlogin-row">
        {[1, 2, 3].map((n) => (
          <button key={n} type="button" className="btn btn-soft" disabled={busy} onClick={() => void enter(n)}>
            {text.user(n)}
          </button>
        ))}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
