import { type ClipboardEvent, type FormEvent, type ReactNode, useRef, useState } from "react";
import type { PlaceCandidate } from "../../shared/types";
import { currentLang, type Lang, t } from "../i18n";
import { ApiFailure, messageOf } from "../lib/api";
import { IconChevron, IconSearch } from "./icons";
import { Spinner } from "./parts";

interface Props {
  search: (q: string) => Promise<PlaceCandidate[]>;
  onPick: (c: PlaceCandidate) => void;
  initialQuery?: string;
  onQueryChange?: (q: string) => void;
  placeholder?: string;
  /** 結果の下に並べる選択肢（地図でピン、場所なしで進む など） */
  children?: ReactNode;
  autoFocus?: boolean;
}

/** 貼った文章の中のリンク。Google マップの「共有」は、店名や住所といっしょにコピーされることがある */
const linkIn = (text: string) => /https?:\/\/\S+/.exec(text)?.[0];

/** 店名か Google マップのリンクで探す。入力中は探さず、送信したときとリンクを貼ったときだけ検索する（検索元の利用条件のため）。
 * リンクは場所が1つに決まるので、候補を出さずにそのまま選ぶ */
export function PlaceSearch({ search, onPick, initialQuery = "", onQueryChange, placeholder = t.search.placeholder, children, autoFocus }: Props) {
  const [q, setQ] = useState(initialQuery);
  const [state, setState] = useState<{ kind: "idle" } | { kind: "busy" } | { kind: "done"; results: PlaceCandidate[]; query: string } | { kind: "error"; error: unknown; lang: Lang; retryable: boolean }>({ kind: "idle" });
  const seq = useRef(0);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(linkIn(q) ?? q.trim());
  };

  const onPaste = (e: ClipboardEvent) => {
    const link = linkIn(e.clipboardData.getData("text"));
    if (!link) return;
    e.preventDefault();
    setQ(link);
    onQueryChange?.(link);
    void run(link);
  };

  const run = async (query: string) => {
    if (!query || state.kind === "busy") return;
    (document.activeElement as HTMLElement | null)?.blur();
    const mine = ++seq.current;
    setState({ kind: "busy" });
    try {
      const results = await search(query);
      if (mine !== seq.current) return;
      if (linkIn(query) && results.length === 1) {
        setState({ kind: "idle" });
        onPick(results[0]!);
      } else setState({ kind: "done", results, query });
    } catch (error) {
      if (mine !== seq.current) return;
      const status = error instanceof ApiFailure ? error.status : 0;
      setState({ kind: "error", error, lang: currentLang(), retryable: status === 0 || status >= 500 });
    }
  };

  return (
    <div className="psearch">
      <form className="psearch-form" onSubmit={submit} role="search">
        <label className="search search-big">
          <IconSearch size={20} />
          <input
            type="search"
            inputMode="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              onQueryChange?.(e.target.value);
            }}
            onPaste={onPaste}
            placeholder={placeholder}
            enterKeyHint="search"
            aria-label={t.search.label}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            // eslint-disable-next-line jsx-a11y/no-autofocus -- 呼び出し側が選ぶ prop（既定は付けない）。開いた直後に打ち始める画面だけ true にする
            autoFocus={autoFocus}
          />
        </label>
        <button type="submit" className="btn btn-primary" disabled={!q.trim() || state.kind === "busy"}>
          {t.search.go}
        </button>
      </form>
      <p className="hint">{t.search.hint}</p>

      {state.kind === "busy" && (
        <div className="psearch-status" role="status">
          <Spinner /> {t.search.busy}
        </div>
      )}
      {/* サーバーの文は頼んだときの言語なので、言語を替えたら消す */}
      {state.kind === "error" && state.lang === currentLang() && (
        <div className="inline-error" role="alert">
          {messageOf(state.error)}
          {state.retryable && (
            <button type="button" className="link-btn" onClick={(e) => submit(e as unknown as FormEvent)}>
              {t.search.again}
            </button>
          )}
        </div>
      )}
      {state.kind === "done" && (
        <>
          {state.results.length === 0 ? (
            <div className="inline-note" role="status">
              {t.search.none(state.query)}
            </div>
          ) : (
            <ul className="rows" aria-label={t.search.results}>
              {state.results.map((c, i) => (
                <li key={`${c.lat},${c.lon},${i}`}>
                  <button type="button" className="row row-result" onClick={() => onPick(c)}>
                    <span className="row-col">
                      <span className="row-main">{c.name}</span>
                      <span className="row-sub">{[c.area, c.address].filter(Boolean).join(t.separator)}</span>
                    </span>
                    <IconChevron size={18} className="row-chev" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {children}
    </div>
  );
}
