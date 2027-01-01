import { useMemo, useRef, useState } from "react";
import type { PlaceList } from "../../shared/types";
import { PlaceThumb } from "../book/PlaceThumb";
import { messageOf, ownerApi } from "../lib/api";
import { applyFilter } from "../lib/filter";
import { placesIn } from "../lib/lists";
import { closeParams, releaseLeaveGuard, useLeaveGuard } from "../lib/nav";
import { confirmAction, toast } from "../ui/feedback";
import { IconClose, IconTrash, IconUp } from "../ui/icons";
import { Spinner } from "../ui/parts";
import { Sheet, useEscape, useSheetClose } from "../ui/Sheet";
import { sameValue } from "./formModel";
import { useLists, useOwnerActions, usePlaces } from "./store";

const SEARCH_FROM = 8;

/** リストを作る・直す。押した順に番号が付く */
export function ListEditor({ list }: { list: PlaceList | null }) {
  return (
    <Sheet variant="full" label={list ? "リストを編集" : "リストを作る"} onClose={() => closeParams({ le: null })} className="flow-sheet">
      <Body list={list} />
    </Sheet>
  );
}

function Body({ list }: { list: PlaceList | null }) {
  const close = useSheetClose();
  const actions = useOwnerActions();
  const places = usePlaces().data;
  const went = useMemo(() => places?.filter((p) => p.status === "went") ?? [], [places]);
  const [started] = useState(() => ({ name: list?.name ?? "", ids: list ? placesIn(list, went).map((p) => p.id) : [] }));
  const [name, setName] = useState(started.name);
  const [ids, setIds] = useState(started.ids);
  // 行の並び。押しても行は動かさない（続けて押したとき、別の場所に当たらないように）。入っている場所が先頭
  const [order, setOrder] = useState(() => [...started.ids, ...went.filter((p) => !started.ids.includes(p.id)).map((p) => p.id)]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const sorted = [...order.flatMap((id) => went.find((p) => p.id === id) ?? []), ...went.filter((p) => !order.includes(p.id))];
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
    const ok = !changed || (await confirmAction("変更を保存せずに閉じますか？", undefined, "保存せずに閉じる", true));
    asking.current = false;
    if (ok) leave();
  };
  useLeaveGuard(changed || busy, () => void cancel());
  useEscape(() => void cancel());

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
      return list ? "保存しました" : "リストを作りました";
    });

  const remove = async () => {
    if (!list || !(await confirmAction(`「${list.name}」を削除しますか？`, "消えるのはリストだけです。中の場所と写真は残ります。", "リストを削除する", true))) return;
    void run(async () => {
      await ownerApi.deleteList(list.id);
      await actions.changeLists((all) => all.filter((l) => l.id !== list.id));
      return "リストを削除しました";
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
        <h2 className="flow-title">{list ? "リストを編集" : "リストを作る"}</h2>
        <button type="button" className="icon-btn" aria-label="閉じる" onClick={() => void cancel()}>
          <IconClose />
        </button>
      </header>
      <div className="flow-body">
        <label className="field-label" htmlFor="l-name">
          リストの名前
        </label>
        <input id="l-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="東京のお店" autoComplete="off" enterKeyHint="done" />
        <p className="hint">友達に公開した場所が1つでも入ると、この名前も友達に見えます。</p>

        <section className="field">
          <h3 className="field-label">入れる場所</h3>
          <p className="hint pick-hint">{went.length === 0 ? "行った場所を追加すると、ここから選べます。" : "押した順に番号が付きます。↑ で順番を上げられます。"}</p>
          {went.length > SEARCH_FROM && (
            <input className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="店名・タグで探す" aria-label="場所を探す" autoComplete="off" />
          )}
          <ul className="pick">
            {rows.map((p) => {
              const n = ids.indexOf(p.id) + 1;
              return (
                <li key={p.id} className="pick-row">
                  <button type="button" className="pick-hit" aria-pressed={n > 0} onClick={() => toggle(p.id)}>
                    <span className="pick-circle">{n > 0 && n}</span>
                    <PlaceThumb place={p} photoUrl={ownerApi.photoUrl} className="pick-thumb" />
                    <span className="pick-name">{p.name}</span>
                  </button>
                  {n > 1 && (
                    <button type="button" className="icon-btn" aria-label={`${p.name}の順番を1つ上げる`} onClick={() => moveUp(p.id)}>
                      <IconUp size={20} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {went.length > 0 && rows.length === 0 && <p className="hint">見つかりません</p>}
        </section>

        {list && (
          <button type="button" className="btn btn-danger-quiet btn-block" onClick={() => void remove()} disabled={busy}>
            <IconTrash size={18} />
            このリストを削除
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
          {list ? "変更を保存" : "リストを作る"}
        </button>
      </footer>
    </div>
  );
}
