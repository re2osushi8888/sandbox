import { useRef, useState } from "react";
import type { OwnerPlace, PlaceList } from "../../shared/types";
import { t } from "../i18n";
import { messageOf, ownerApi } from "../lib/api";
import { closeParams, useCloseStale } from "../lib/nav";
import { toast } from "../ui/feedback";
import { IconCheck, IconPlus } from "../ui/icons";
import { Spinner } from "../ui/parts";
import { Sheet, useSheetClose } from "../ui/Sheet";
import { useLists, useOwnerActions, usePlaces } from "./store";

// 1つの場所を入れるリストを選ぶ（URL の la）。追加したあとの一言と、場所の詳細から開く

export function PickLists({ placeId }: { placeId: string }) {
  const lists = useLists().data;
  const places = usePlaces().data;
  const place = places?.find((p) => p.id === placeId);
  useCloseStale(places !== undefined && !place, { la: null });
  if (!lists || !place) return null;
  return (
    <Sheet label={t.addToList} onClose={() => closeParams({ la: null })} className="small-sheet">
      <Body place={place} lists={lists} />
    </Sheet>
  );
}

function Body({ place, lists }: { place: OwnerPlace; lists: PlaceList[] }) {
  const close = useSheetClose();
  const actions = useOwnerActions();
  const [typing, setTyping] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  /** 通信の間は二重に押せない */
  const run = async (work: () => Promise<string>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      toast(await work());
    } catch (e) {
      toast(messageOf(e), "error");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const toggle = (list: PlaceList) =>
    run(async () => {
      const isIn = list.placeIds.includes(place.id);
      const wanted = lists.filter((l) => (l.id === list.id ? !isIn : l.placeIds.includes(place.id))).map((l) => l.id);
      const saved = await ownerApi.setPlaceLists(place.id, wanted);
      await actions.changeLists(() => saved);
      return (isIn ? t.pickLists.removed : t.pickLists.added)(list.name);
    });

  const make = () =>
    run(async () => {
      const saved = await ownerApi.createList({ name: name.trim(), placeIds: [place.id] });
      await actions.changeLists((all) => [saved, ...all.filter((l) => l.id !== saved.id)]);
      setName("");
      setTyping(false);
      return t.pickLists.added(saved.name);
    });

  return (
    <div className="sheet-body pad">
      <h2 className="sheet-title sheet-title-q">{t.addToList}</h2>
      <p className="sheet-lead">
        {place.name}
        <br />
        {lists.length === 0 ? t.pickLists.empty : t.pickLists.lead}
      </p>
      <ul className="pick">
        {lists.map((list) => {
          const on = list.placeIds.includes(place.id);
          return (
            <li key={list.id} className="pick-row">
              <button type="button" className="pick-hit" aria-pressed={on} disabled={busy} onClick={() => void toggle(list)}>
                <span className="pick-circle">{on && <IconCheck size={16} />}</span>
                <span className="pick-name">{list.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {typing || lists.length === 0 ? (
        <form
          className="pick-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) void make();
          }}
        >
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder={t.listEditor.namePlaceholder} aria-label={t.listEditor.name} autoComplete="off" enterKeyHint="done" />
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
            {busy && <Spinner />}
            {t.pickLists.make}
          </button>
        </form>
      ) : (
        <button type="button" className="btn btn-plain btn-block" onClick={() => setTyping(true)}>
          <IconPlus size={18} />
          {t.listShare.makeList}
        </button>
      )}
      <div className="btn-col">
        <button type="button" className="btn btn-soft btn-block" onClick={close}>
          {t.close}
        </button>
      </div>
    </div>
  );
}
