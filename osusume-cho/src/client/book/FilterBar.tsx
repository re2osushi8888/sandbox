import { type ReactNode, useEffect, useMemo, useRef } from "react";
import { t } from "../i18n";
import { type AnyPlace, applyFilter, chipCounts, type Filter, isOwnerPlace, prefCounts, prefLabel, statusCounts } from "../lib/filter";
import { hasLabels, hasPlaceChoice, labelSummary, placeSummary } from "../lib/filterSummary";
import { carryOnBack, closeParams, openParams, setParams } from "../lib/nav";
import { IconClose, IconList, IconPin, IconTag } from "../ui/icons";
import { TagChip } from "../ui/parts";
import { Sheet, useSheetClose } from "../ui/Sheet";

/** 条件をすべて外す URL の書き換え */
export const CLEAR_FILTERS = { q: null, st: null, pf: null, a: null, g: null, s: null, bb: null, ai: null };

type Kind = "place" | "label";

interface Props {
  places: AnyPlace[];
  filter: Filter;
  /** 行った／行きたい を出す（自分の地図だけ） */
  status: boolean;
  /** 開いている選ぶシート（URL の fs） */
  open: string | null;
  /** リストを選ぶボタン。出さないときは無し */
  onLists?: () => void;
  /** 自分の地図だけ。確認待ちの数と、開く画面 */
  review?: { waiting: number; open: () => void };
}

/**
 * 一覧の上の絞り込み。1段目は状態とリスト、2段目は場所とラベル（押すとシートで選ぶ）。
 * 状態の無い友達の帳面は、1段にまとめる
 */
export function FilterBar({ places, filter, status, open, onLists, review }: Props) {
  const added = useMemo(() => places.filter((p) => isOwnerPlace(p) && p.ai).length, [places]);
  const showAi = status && (added > 0 || Boolean(filter.ai));
  const waiting = status && review ? review.waiting : 0;
  const place = placeSummary(filter);
  const label = labelSummary(filter);
  const showPlace = place !== null || hasPlaceChoice(places);
  const showLabel = label !== null || hasLabels(places);
  const lists = onLists && (
    <button type="button" className="flists" aria-haspopup="dialog" onClick={onLists}>
      <IconList size={18} />
      <span>{t.sheet.lists}</span>
    </button>
  );
  const picks = (
    <>
      {filter.bounds && (
        <button type="button" className="fpick" data-on="true" onClick={() => setParams({ bb: null })}>
          <span className="fpick-body">
            {t.sheet.thisArea}
            <IconClose size={14} />
          </span>
        </button>
      )}
      {showPlace && <PickButton name={t.sheet.place} icon={<IconPin size={16} />} chosen={place} clearLabel={t.sheet.clearPlace} onOpen={() => openParams({ fs: "place" })} onClear={() => setParams({ pf: null, a: null })} />}
      {showLabel && <PickButton name={t.sheet.label} icon={<IconTag size={16} />} chosen={label} clearLabel={t.sheet.clearLabel} onOpen={() => openParams({ fs: "label" })} onClear={() => setParams({ g: null, s: null })} />}
      {review && waiting > 0 && (
        <button type="button" className="fpick" aria-haspopup="dialog" onClick={review.open}>
          <span className="fpick-body fpick-waiting">{t.ai.waitingCount(waiting)}</span>
        </button>
      )}
      {showAi && (
        <button type="button" className="fpick" data-on={Boolean(filter.ai)} aria-pressed={Boolean(filter.ai)} onClick={() => setParams({ ai: filter.ai ? null : "1" })}>
          <span className="fpick-body">
            {t.ai.added} {added}
          </span>
        </button>
      )}
    </>
  );
  const hasPicks = showPlace || showLabel || showAi || waiting > 0 || Boolean(filter.bounds);

  return (
    <div className="fbar" role="group" aria-label={t.sheet.filters}>
      {status ? (
        <>
          <div className="fbar-row">
            <StatusSegments places={places} filter={filter} />
            {lists}
          </div>
          {hasPicks && <div className="fbar-row fbar-picks">{picks}</div>}
        </>
      ) : (
        (hasPicks || lists) && (
          <div className="fbar-row fbar-picks">
            {picks}
            {lists}
          </div>
        )
      )}
      {(open === "place" || open === "label") && <FilterSheet kind={open} places={places} filter={filter} />}
    </div>
  );
}

function StatusSegments({ places, filter }: { places: AnyPlace[]; filter: Filter }) {
  const counts = useMemo(() => statusCounts(places, filter), [places, filter]);
  const options = [
    ["", t.sheet.all, counts.all],
    ["want", t.want, counts.want],
    ["went", t.went, counts.went],
  ] as const;
  return (
    <div className="fseg" role="radiogroup" aria-label={t.sheet.status}>
      {options.map(([value, name, count]) => (
        <label key={value} className="fseg-item">
          <input type="radio" name="st" className="visually-hidden" aria-label={t.sheet.statusCount(name, count)} checked={(filter.status ?? "") === value} onChange={() => setParams({ st: value || null })} />
          <span>{name}</span>
        </label>
      ))}
    </div>
  );
}

interface PickProps {
  name: string;
  icon: ReactNode;
  /** 選んでいるもの。何も選んでいなければ null */
  chosen: string | null;
  clearLabel: string;
  onOpen: () => void;
  onClear: () => void;
}

function PickButton({ name, icon, chosen, clearLabel, onOpen, onClear }: PickProps) {
  const main = useRef<HTMLButtonElement>(null);
  return (
    <span className="fpick-wrap" data-on={chosen !== null}>
      {/* 閉じたあとにここへフォーカスを戻すので、選んでいてもいなくても同じボタンにする */}
      <button ref={main} type="button" className="fpick" data-on={chosen !== null} aria-haspopup="dialog" aria-label={chosen === null ? undefined : `${name} ${chosen}`} onClick={onOpen}>
        <span className="fpick-body">
          {icon}
          <span className="fpick-text">{chosen ?? name}</span>
          {chosen === null && <span aria-hidden="true">▾</span>}
        </span>
      </button>
      {chosen !== null && (
        <button
          type="button"
          className="fpick-clear"
          aria-label={clearLabel}
          onClick={() => {
            onClear();
            main.current?.focus();
          }}
        >
          <IconClose size={14} />
        </button>
      )}
    </span>
  );
}

function FilterSheet({ kind, places, filter }: { kind: Kind; places: AnyPlace[]; filter: Filter }) {
  const title = kind === "place" ? t.sheet.placeTitle : t.sheet.labelTitle;
  const { pref, area, genre, scene } = filter;
  // 選ぶたびに URL を置き換えるので、もどって閉じると開く前の値に戻ってしまう
  useEffect(() => carryOnBack({ pf: pref || null, a: area, g: genre, s: scene }), [pref, area, genre, scene]);
  return (
    <Sheet label={title} onClose={() => closeParams({ fs: null })} className="small-sheet">
      <h2 className="sheet-title fsheet-title">{title}</h2>
      <div className="sheet-body fsheet-body">{kind === "place" ? <PlaceChoices places={places} filter={filter} /> : <LabelChoices places={places} filter={filter} />}</div>
      <FilterFoot kind={kind} places={places} filter={filter} />
    </Sheet>
  );
}

function FilterFoot({ kind, places, filter }: { kind: Kind; places: AnyPlace[]; filter: Filter }) {
  const close = useSheetClose();
  const count = useMemo(() => applyFilter(places, filter).length, [places, filter]);
  const chosen = kind === "place" ? placeSummary(filter) : labelSummary(filter);
  return (
    <div className="fsheet-foot">
      <button type="button" className="text-btn" disabled={chosen === null} onClick={() => setParams(kind === "place" ? { pf: null, a: null } : { g: null, s: null })}>
        {t.sheet.clearPicked}
      </button>
      <button type="button" className="btn btn-primary btn-lg fsheet-see" onClick={close}>
        <span aria-live="polite">{t.sheet.seeCount(count)}</span>
      </button>
    </div>
  );
}

const toggled = (list: string[], name: string) => (list.includes(name) ? list.filter((n) => n !== name) : [...list, name]);

function Choices({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title}>
      <h3 className="fsheet-head">{title}</h3>
      <div className="chips chips-wrap">{children}</div>
    </div>
  );
}

/** 県は1つ、エリアはいくつでも。県がいくつかあるときは、県を選んでからエリアを並べる */
function PlaceChoices({ places, filter }: { places: AnyPlace[]; filter: Filter }) {
  const { pref, area } = filter;
  const prefs = useMemo(() => prefCounts(applyFilter(places, { ...filter, pref: "", area: [] })), [places, filter]);
  const areas = useMemo(() => chipCounts(places, filter, ["area"]), [places, filter]);
  // ほかの条件で0件になった県も、選んでいる間は外せるように残す
  const shown = pref !== "" && !prefs.some((p) => p.pref === pref) ? [...prefs, { pref, count: 0 }] : prefs;
  const choosing = pref === "" && area.length === 0 && prefs.length > 1;
  return (
    <>
      {(shown.length > 1 || pref !== "") && (
        <Choices title={t.sheet.prefectures}>
          {shown.map((p) => (
            <TagChip key={p.pref} name={prefLabel(p.pref)} count={p.count} selected={p.pref === pref} onClick={() => setParams({ pf: p.pref === pref ? null : p.pref, a: null })} />
          ))}
        </Choices>
      )}
      {!choosing && areas.length > 0 && (
        <Choices title={t.sheet.areas}>
          {areas.map((a) => (
            <TagChip key={a.name} name={a.name} count={a.count} selected={a.selected} onClick={() => setParams({ a: toggled(area, a.name) })} />
          ))}
        </Choices>
      )}
    </>
  );
}

function LabelChoices({ places, filter }: { places: AnyPlace[]; filter: Filter }) {
  const chips = useMemo(() => chipCounts(places, filter, ["genre", "scene"]), [places, filter]);
  return (
    <>
      {(
        [
          ["genre", "g", t.form.genre],
          ["scene", "s", t.form.scene],
        ] as const
      ).map(([kind, key, title]) => {
        const own = chips.filter((c) => c.kind === kind);
        return (
          own.length > 0 && (
            <Choices key={kind} title={title}>
              {own.map((c) => (
                <TagChip key={c.name} name={c.name} count={c.count} selected={c.selected} onClick={() => setParams({ [key]: toggled(filter[kind], c.name) })} />
              ))}
            </Choices>
          )
        );
      })}
    </>
  );
}
