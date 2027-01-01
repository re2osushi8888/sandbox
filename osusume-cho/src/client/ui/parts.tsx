import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiFailure } from "../lib/api";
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

/** 要素の高さを追いかける（固定の見出しの下に、中身を始めるため） */
export function useHeight(initial: number): [React.RefObject<HTMLElement | null>, number] {
  const ref = useRef<HTMLElement>(null);
  const [height, setHeight] = useState(initial);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    setHeight(el.offsetHeight);
    return () => ro.disconnect();
  }, []);
  return [ref, height];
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
  const message = error instanceof ApiFailure ? error.message : "うまくいきませんでした";
  const network = error instanceof ApiFailure && error.kind === "network";
  return (
    <div className="empty" role="alert">
      <div className="empty-emoji" aria-hidden="true">
        {network ? "📡" : "🙇"}
      </div>
      <h2 className="empty-title">{network ? "つながりませんでした" : "読み込めませんでした"}</h2>
      <p className="empty-body">{network ? "電波のよいところで、もう一度試してください。" : message}</p>
      {onRetry && (
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          もう一度試す
        </button>
      )}
    </div>
  );
}

/** リンクを見せる欄。選択できる入力欄と、コピー・共有を必ず置く（clipboard / share が使えない環境の代わり） */
export function LinkBox({ url, shareTitle }: { url: string; shareTitle: string }) {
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
      toast("リンクをコピーしました");
    } else {
      // コピーできない環境では、欄を選択して長押しのコピーを案内する
      input.current?.focus();
      input.current?.select();
      toast("欄を長押しして「コピー」を選んでください", "error");
    }
  };

  return (
    <div className="linkbox">
      <input
        ref={input}
        className="linkbox-field"
        readOnly
        value={url}
        aria-label="リンク"
        onFocus={(e) => e.currentTarget.select()}
        inputMode="none"
        spellCheck={false}
        autoCapitalize="off"
      />
      <div className="linkbox-actions">
        <button type="button" className="btn btn-soft" onClick={copy}>
          <IconCopy size={18} />
          {copied ? "コピーしました" : "コピー"}
        </button>
        {canShare() && (
          <button type="button" className="btn btn-soft" onClick={() => void shareLink(url, shareTitle)}>
            <IconShare size={18} />
            共有
          </button>
        )}
      </div>
      {kind === "local" && <p className="note-warn">いまのアドレスは localhost なので、このリンクは友達には開けません。公開したあとのアドレスで開き直すと、そのまま送れます。</p>}
      {kind === "lan" && <p className="note-warn">いまのアドレスは同じ Wi-Fi の中だけで使えます。外にいる友達には開けません。</p>}
    </div>
  );
}
