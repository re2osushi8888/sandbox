import { useMemo } from "react";
import type { TagKind } from "../../shared/types";
import { type AnyPlace, type Filter, isFiltering, chipCounts } from "../lib/filter";
import { TagChip } from "../ui/parts";

interface Props {
  places: AnyPlace[];
  filter: Filter;
  onChange: (kind: TagKind, names: string[]) => void;
  onClear: () => void;
}

/** タグで絞り込む横並びのチップ。付いているタグが無ければ何も出さない */
export function TagBar({ places, filter, onChange, onClear }: Props) {
  const tags = useMemo(() => chipCounts(places, filter, ["genre", "scene"]), [places, filter]);
  // 県は上のエリアの段で外す
  const filtering = isFiltering({ ...filter, pref: "" });
  if (tags.length === 0 && !filtering) return null;
  const toggle = (kind: TagKind, name: string) => {
    const current = filter[kind];
    onChange(kind, current.includes(name) ? current.filter((t) => t !== name) : [...current, name]);
  };
  return (
    <div className="chips" role="group" aria-label="タグで絞り込む">
      {filtering && (
        <button type="button" className="chip chip-clear" onClick={onClear}>
          <span className="chip-body">すべて外す</span>
        </button>
      )}
      {tags.map((t) => (
        <TagChip key={`${t.kind}:${t.name}`} name={t.name} count={t.count} selected={t.selected} onClick={() => toggle(t.kind, t.name)} />
      ))}
    </div>
  );
}
