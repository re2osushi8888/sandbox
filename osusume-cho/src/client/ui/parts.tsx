import { type ReactNode, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { ApiFailure, messageOf } from "../lib/api";
import { canShare, copyText, originKind, shareLink } from "../lib/device";
import { IconCopy, IconShare } from "./icons";
import { toast } from "./feedback";

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  className = "",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  label: string;
  className?: string;
}) {
  return (
    <div className={`segmented ${className}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className="seg" data-on={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 友達の色（styles.css の data-tone）。名前で決めるので、「友達」の一覧と帳面で同じ色になる */
export const toneOf = (name: string) => [...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 4;

/** 表示だけの小さなタグ */
export function Tag({ name }: { name: string }) {
  return <span className="tag">{name}</span>;
}

/** 押せるタグ（絞り込み・フォーム用）。件数は絞り込みのときだけ */
export function TagChip({ name, selected, count, onClick }: { name: string; selected: boolean; count?: number; onClick: () => void }) {
  return (
    <button type="button" className="chip" aria-pressed={selected} onClick={onClick}>
      <span className="chip-body">
        {name}
        {count !== undefined && <span className="chip-count">{count}</span>}
      </span>
    </button>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function Spinner({ label }: { label?: string }) {
  return <span className="spinner" role={label ? "status" : undefined} aria-label={label} />;
}

export function EmptyState({ emoji, title, children }: { emoji: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-emoji" aria-hidden="true">
        {emoji}
      </div>
      <h2 className="empty-title">{title}</h2>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof ApiFailure ? messageOf(error) : t.errors.unknown;
  const network = error instanceof ApiFailure && error.kind === "network";
  return (
    <div className="empty" role="alert">
      <div className="empty-emoji" aria-hidden="true">
        {network ? "📡" : "🙇"}
      </div>
      <h2 className="empty-title">{network ? t.errors.offlineTitle : t.errors.loadTitle}</h2>
      <p className="empty-body">{network ? t.errors.offlineBody : message}</p>
      {onRetry && (
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          {t.tryAgain}
        </button>
      )}
    </div>
  );
}

/** リンクを見せる欄。選択できる入力欄と、コピー・共有を必ず置く（clipboard / share が使えない環境の代わり） */
export function LinkBox({ url, shareTitle, shareText, shownOnce = false }: { url: string; shareTitle: string; /** 共有先の本文に添える文 */ shareText?: string; /** あとからは見られないリンク */ shownOnce?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  const kind = originKind();
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    const ok = await copyText(url);
    if (ok) {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1800);
      toast(t.link.copiedToast);
    } else {
      // コピーできない環境では、欄を選択して長押しのコピーを案内する
      input.current?.focus();
      input.current?.select();
      toast(t.link.copyByHand, "error");
    }
  };

  return (
    <div className="linkbox">
      <input
        ref={input}
        className="linkbox-field"
        readOnly
        value={url}
        aria-label={t.link.label}
        onFocus={(e) => e.currentTarget.select()}
        inputMode="none"
        spellCheck={false}
        autoCapitalize="off"
      />
      <div className="linkbox-actions">
        <button type="button" className="btn btn-soft" onClick={copy}>
          <IconCopy size={18} />
          {copied ? t.link.copied : t.link.copy}
        </button>
        {canShare() && (
          <button type="button" className="btn btn-soft" onClick={() => void shareLink(url, shareTitle, shareText)}>
            <IconShare size={18} />
            {t.link.share}
          </button>
        )}
      </div>
      {kind === "local" && <p className="note-warn">{shownOnce ? t.link.localWarningOnce : t.link.localWarning}</p>}
      {kind === "lan" && <p className="note-warn">{t.link.lanWarning}</p>}
    </div>
  );
}
