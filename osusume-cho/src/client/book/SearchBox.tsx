import { useEffect, useEffectEvent, useState } from "react";
import { t } from "../i18n";
import { IconSearch } from "../ui/icons";

/** 店名・タグで絞る欄。打っている最中は伝えず、少し待ってから反映する */
interface Props {
  value: string;
  onChange: (q: string | null) => void;
  onFocus?: () => void;
  /** 欄を離れた。空のままかを知らせる */
  onLeave?: (empty: boolean) => void;
}

export function SearchBox({ value, onChange, onFocus, onLeave }: Props) {
  const [text, setText] = useState(value);
  // 外から value が変わったら、打っている文字もそれに合わせる（effect ではなく描画の中で直す）
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setText(value);
  }
  // onChange は毎回新しい関数になる。待ち時間を測り直さない
  const report = useEffectEvent((q: string) => onChange(q.trim() ? q : null));
  useEffect(() => {
    if (text === value) return;
    const id = window.setTimeout(() => report(text), 220);
    return () => clearTimeout(id);
  }, [text, value]);
  return (
    <label className="search">
      <IconSearch size={18} />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={onFocus}
        onBlur={(e) => onLeave?.(!e.currentTarget.value.trim())}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        placeholder={t.home.searchPlaceholder}
        enterKeyHint="search"
        aria-label={t.home.searchLabel}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
      />
    </label>
  );
}
