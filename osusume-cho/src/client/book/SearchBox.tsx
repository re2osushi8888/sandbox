import { useEffect, useState } from "react";
import { IconSearch } from "../ui/icons";

/** 店名・タグで絞る欄。打っている最中は伝えず、少し待ってから反映する */
export function SearchBox({ value, onChange }: { value: string; onChange: (q: string | null) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text === value) return;
    const id = window.setTimeout(() => onChange(text.trim() ? text : null), 220);
    return () => clearTimeout(id);
    // onChange は毎回新しい関数になる。待ち時間を測り直さない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, value]);
  return (
    <label className="search">
      <IconSearch size={18} />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        placeholder="店名・タグ"
        enterKeyHint="search"
        aria-label="場所を探す"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
      />
    </label>
  );
}
