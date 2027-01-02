import { chooseLang, t, useLang } from "../i18n";
import { toast } from "./feedback";

/** 画面の右上で、日本語と英語を切り替える。入力の途中でも、打った文字はそのまま残る */
export function LangButton({ className = "" }: { className?: string }) {
  const other = useLang() === "ja" ? "en" : "ja";
  return (
    <button type="button" className={`lang-btn ${className}`} lang={other} aria-label={t.lang.switchTo} onClick={() => void chooseLang(other).catch(() => toast(t.errors.offline, "error"))}>
      {t.lang.short}
    </button>
  );
}
