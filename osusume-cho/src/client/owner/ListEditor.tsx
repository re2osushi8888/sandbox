import { useMemo, useRef, useState } from "react";
import type { PlaceList } from "../../shared/types";
import { t } from "../i18n";
import { PlaceThumb } from "../book/PlaceThumb";
import { messageOf, ownerApi } from "../lib/api";
import { applyFilter, isWant } from "../lib/filter";
import { placesIn } from "../lib/lists";
import { closeParams, openParams, releaseLeaveGuard, useLeaveGuard, useParams } from "../lib/nav";
import { confirmAction, toast } from "../ui/feedback";
import { IconBookmark, IconCheck, IconClose, IconPlus, IconTrash, IconUp } from "../ui/icons";
import { Spinner } from "../ui/parts";
import { Sheet, useEscape, useSheetClose } from "../ui/Sheet";
import { sameValue } from "./formModel";
import { useLists, useOwnerActions, usePlaces } from "./store";

const SEARCH_FROM = 8;

/** リストを作る・直す。押した順に番号が付く */
export function ListEditor({ list }: { list: PlaceList | null }) {
  return (
    <Sheet variant="full" label={list ? t.listEditor.editTitle : t.listEditor.newTitle} onClose={() => closeParams({ le: null })} className="flow-sheet">
      <Body list={list} />
    </Sheet>
  );
}

function Body({ list }: { list: PlaceList | null }) {
  const close = useSheetClose();
  const actions = useOwnerActions();
  const places = usePlaces().data;
  const all = useMemo(() => places ?? [], [places]);
  const [started] = useState(() => ({ name: list?.name ?? "", ids: list ? placesIn(list, all).map((p) => p.id) : [] }));
  const [name, setName] = useState(started.name);
  const [ids, setIds] = useState(started.ids);
  // 行の並び。押しても行は動かさない（続けて押したとき、別の場所に当たらないように）。入っている場所が先頭
  const [order, setOrder] = useState(() => [...started.ids, ...all.filter((p) => !started.ids.includes(p.id)).map((p) => p.id)]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  // 「新しい店を探して足す」。追加の画面はこの上に重なり、入力した名前や選んだ場所はそのまま残る。
  // 閉じて戻ったら、その間にできた場所を選んだ状態にする
  const adding = useParams().has("f");
  const [before, setBefore] = useState<ReadonlySet<string> | null>(null);
  if (before && !adding) {
    const made = all.filter((p) => !before.has(p.id)).map((p) => p.id);
    setBefore(null);
    if (made.length > 0) {
      setIds((chosen) => [...chosen, ...made.filter((id) => !chosen.includes(id))]);
      // 行は、入っている場所を番号順に先頭へ集め、足した場所がその続きに見えるようにする
      setOrder((rows) => [...new Set([...ids, ...made, ...rows])]);
      setQuery("");
    }
  }
  const findNew = () => {
    setBefore(new Set(all.map((p) => p.id)));
    openParams({ f: "new" });
  };

  const sorted = [...order.flatMap((id) => all.find((p) => p.id === id) ?? []), ...all.filter((p) => !order.includes(p.id))];
  const rows = applyFilter(sorted, { q: query, pref: "", area: [], genre: [], scene: [] });
  const changed = !sameValue({ name, ids }, started);

  const leave = () => {
    releaseLeaveGuard();
    close();
  };
  const asking = useRef(false);
  const cancel = async () => {
    if (busyRef.current || asking.current) return;
    asking.current = true;
    const ok = !changed || (await confirmAction(t.listEditor.leaveTitle, undefined, t.listEditor.leave, true));
    asking.current = false;
    if (ok) leave();
  };
  useLeaveGuard(changed || busy, () => void cancel());
  useEscape(() => void cancel(), !adding);

  /** 通信の間は二重に押せない。うまくいったら閉じる */
  const run = async (work: () => Promise<string>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      toast(await work());
      leave();
    } catch (e) {
      setError(messageOf(e));
      busyRef.current = false;
      setBusy(false);
    }
  };

  // 通信が切れて、作れたかどうか分からないまま押し直したときに、同じリストを2つ作らない
  const currentLists = useLists().data;
  const known = useRef(new Set(currentLists?.map((l) => l.id)));
  const tried = useRef<string | null>(null);
  const create = async (input: { name: string; placeIds: string[] }) => {
    const lost = tried.current === null ? undefined : (await ownerApi.lists()).find((l) => l.name === tried.current && !known.current.has(l.id));
    if (lost) return ownerApi.patchList(lost.id, input);
    tried.current = input.name;
    return ownerApi.createList(input);
  };

  const save = () =>
    run(async () => {
      const patch = { ...(name === started.name ? {} : { name: name.trim() }), ...(sameValue(ids, started.ids) ? {} : { placeIds: ids }) };
      // 変えた項目だけ送る（名前だけ直したときに、ほかで足した場所を消さない）
      const saved = list ? await ownerApi.patchList(list.id, patch) : await create({ name: name.trim(), placeIds: ids });
      await actions.changeLists((all) => (list ? all.map((l) => (l.id === saved.id ? saved : l)) : [saved, ...all.filter((l) => l.id !== saved.id)]));
      return list ? t.saved : t.listEditor.made;
    });

  const remove = async () => {
    if (!list || !(await confirmAction(t.listEditor.deleteTitle(list.name), t.listEditor.deleteBody, t.listEditor.deleteConfirm, true))) return;
    void run(async () => {
      await ownerApi.deleteList(list.id);
      await actions.changeLists((all) => all.filter((l) => l.id !== list.id));
      return t.listEditor.deleted;
    });
  };

  const toggle = (id: string) => setIds((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]));
  /** 1つ前の番号と入れ替える。行の位置も入れ替えて、見た目の順番を合わせる */
  const moveUp = (id: string) => {
    const before = ids[ids.indexOf(id) - 1]!;
    const swap = (all: string[]) => all.map((x) => (x === id ? before : x === before ? id : x));
    setIds(swap);
    setOrder(swap(sorted.map((p) => p.id)));
  };

  return (
    <div className="flow">
      <header className="flow-head">
        <span className="icon-btn-spacer" />
        <h2 className="flow-title">{list ? t.listEditor.editTitle : t.listEditor.newTitle}</h2>
        <button type="button" className="icon-btn" aria-label={t.close} onClick={() => void cancel()}>
          <IconClose />
        </button>
      </header>
      <div className="flow-body">
        <label className="field-label" htmlFor="l-name">
          {t.listEditor.name}
        </label>
        <input id="l-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder={t.listEditor.namePlaceholder} autoComplete="off" enterKeyHint="done" />
        <p className="hint">{t.listEditor.nameHint}</p>

        <section className="field">
          <h3 className="field-label">{t.listEditor.places}</h3>
          <p className="hint pick-hint">{all.length === 0 ? t.listEditor.noPlaces : t.listEditor.orderHint}</p>
          <button type="button" className="btn btn-soft btn-block pick-new" onClick={findNew} disabled={busy}>
            <IconPlus size={18} />
            {t.listEditor.findNew}
          </button>
          {all.length > SEARCH_FROM && (
            <input className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.listEditor.search} aria-label={t.home.searchLabel} autoComplete="off" />
          )}
          <ul className="pick">
            {rows.map((p) => {
              const n = ids.indexOf(p.id) + 1;
              return (
                <li key={p.id} className="pick-row">
                  <button type="button" className="pick-hit" aria-pressed={n > 0} onClick={() => toggle(p.id)}>
                    <span className="pick-circle">{n > 0 && n}</span>
                    <PlaceThumb place={p} photoUrl={ownerApi.photoUrl} className="pick-thumb" />
                    <span className="pick-name">
                      {p.name}
                      <span className={`brow-status brow-${isWant(p) ? "want" : "went"} pick-status`}>
                        {isWant(p) ? <IconBookmark size={13} /> : <IconCheck size={13} />}
                        {isWant(p) ? t.want : t.went}
                      </span>
                    </span>
                  </button>
                  {n > 1 && (
                    <button type="button" className="icon-btn" aria-label={t.listEditor.moveUp(p.name)} onClick={() => moveUp(p.id)}>
                      <IconUp size={20} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {all.length > 0 && rows.length === 0 && <p className="hint">{t.listEditor.none}</p>}
        </section>

        {list && (
          <button type="button" className="btn btn-danger-quiet btn-block" onClick={() => void remove()} disabled={busy}>
            <IconTrash size={18} />
            {t.listEditor.delete}
          </button>
        )}
      </div>
      <footer className="flow-foot">
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="btn btn-primary btn-block btn-lg" onClick={() => void save()} disabled={busy || !name.trim() || !changed}>
          {busy && <Spinner />}
          {list ? t.saveChanges : t.listEditor.newTitle}
        </button>
      </footer>
    </div>
  );
}
