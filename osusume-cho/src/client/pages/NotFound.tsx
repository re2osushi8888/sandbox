import { t } from "../i18n";

export function NotFound({ title = t.errors.pageTitle }: { title?: string }) {
  return (
    <div className="gate">
      <div className="gate-card">
        <div className="gate-emoji" aria-hidden="true">
          🍃
        </div>
        <h1>{title}</h1>
        <p>{t.errors.pageBody}</p>
      </div>
    </div>
  );
}
