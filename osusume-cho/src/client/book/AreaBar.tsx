import { useMemo } from "react";
import { type AnyPlace, applyFilter, chipCounts, type Filter, prefCounts, prefLabel } from "../lib/filter";
import { TagChip } from "../ui/parts";

interface Props {
  places: AnyPlace[];
  filter: Filter;
  onChange: (pref: string, areas: string[]) => void;
}

/** 場所で絞る横並びのチップ。県がいくつかあれば先に県を選び、選んだ県（か、1つだけの県）の中はエリアを並べる */
export function AreaBar({ places, filter, onChange }: Props) {
  const prefs = useMemo(() => prefCounts(applyFilter(places, { ...filter, pref: "", area: [] })), [places, filter]);
  const areas = useMemo(() => chipCounts(places, filter, ["area"]), [places, filter]);
  const { pref, area } = filter;
  const choosing = pref === "" && area.length === 0 && prefs.length > 1;
  if (!choosing && pref === "" && areas.length === 0) return null;
  return (
    <div className="chips" role="group" aria-label="場所で絞り込む">
      {pref !== "" && <TagChip name={prefLabel(pref)} selected onClick={() => onChange("", [])} />}
      {choosing
        ? prefs.map((p) => <TagChip key={p.pref} name={prefLabel(p.pref)} count={p.count} selected={false} onClick={() => onChange(p.pref, [])} />)
        : areas.map((a) => (
            <TagChip key={a.name} name={a.name} count={a.count} selected={a.selected} onClick={() => onChange(pref, a.selected ? area.filter((n) => n !== a.name) : [...area, a.name])} />
          ))}
    </div>
  );
}
