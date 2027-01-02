import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { t } from "../i18n";
import { messageOf, ownerApi } from "../lib/api";
import { aiEntriesOptions, ownerKeys } from "../lib/queries";
import { toast } from "../ui/feedback";
import { useSession } from "./session";
import { useLists, usePlaces } from "./store";

/** AI がリストに入れようとしたもの（友達に見えるので確認待ち）。listId を渡せばそのリストの分だけ */
export function AiWaiting({ listId }: { listId?: string }) {
  const { me } = useSession();
  const client = useQueryClient();
  const entries = useQuery(aiEntriesOptions(me.id)).data;
  const places = usePlaces().data;
  const lists = useLists().data;
  const [busy, setBusy] = useState(false);
  const rows = (entries?.waiting ?? []).flatMap((entry) => {
    const place = places?.find((p) => p.id === entry.placeId);
    const list = lists?.find((l) => l.id === entry.listId);
    return place && list && (!listId || entry.listId === listId) ? [{ place, list }] : [];
  });
  if (rows.length === 0) return null;

  const answer = async (list: string, place: string, accept: boolean) => {
    setBusy(true);
    try {
      await ownerApi.answerProposal(list, place, accept);
      toast(accept ? t.ai.accepted : t.ai.rejected);
    } catch (error) {
      toast(messageOf(error), "error");
    }
    await Promise.all([ownerKeys.aiEntries(me.id), ownerKeys.lists(me.id), ownerKeys.places(me.id)].map((queryKey) => client.invalidateQueries({ queryKey, exact: true })));
    setBusy(false);
  };

  return (
    <div className="ai-waiting">
      <p>{t.ai.waitingLead}</p>
      <ul className="rows">
        {rows.map(({ place, list }) => (
          <li key={`${list.id}:${place.id}`} className="row">
            <span className="row-col">
              <span className="row-main row-wrap">{place.name}</span>
              {!listId && <span className="row-sub">{list.name}</span>}
            </span>
            <button type="button" className="btn btn-soft" disabled={busy} aria-label={t.ai.rejectFor(place.name)} onClick={() => void answer(list.id, place.id, false)}>
              {t.ai.reject}
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} aria-label={t.ai.acceptFor(place.name)} onClick={() => void answer(list.id, place.id, true)}>
              {t.ai.accept}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
