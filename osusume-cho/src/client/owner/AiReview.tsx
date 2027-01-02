import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { OwnerPlace } from "../../shared/types";
import { t } from "../i18n";
import { messageOf, ownerApi } from "../lib/api";
import { closeParams } from "../lib/nav";
import { aiEntriesOptions, ownerKeys } from "../lib/queries";
import { confirmAction, toast } from "../ui/feedback";
import { Sheet, useSheetClose } from "../ui/Sheet";
import { AiWaiting } from "./AiWaiting";
import { useSession } from "./session";
import { usePlaces } from "./store";

/** 呼び出し1回ごと。新しい順 */
function batchesOf(places: OwnerPlace[]) {
  const batches = new Map<string, OwnerPlace[]>();
  for (const p of places) if (p.ai) batches.set(p.ai.batch, [...(batches.get(p.ai.batch) ?? []), p]);
  return [...batches].map(([id, all]) => ({ id, all, at: all.reduce((a, p) => (p.createdAt > a ? p.createdAt : a), "") })).sort((a, b) => b.at.localeCompare(a.at));
}

function Body() {
  const { me } = useSession();
  const client = useQueryClient();
  const close = useSheetClose();
  const batches = batchesOf(usePlaces().data ?? []);
  const waiting = useQuery(aiEntriesOptions(me.id)).data?.waiting.length ?? 0;
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    try {
      toast(await action());
    } catch (error) {
      toast(messageOf(error), "error");
    }
    await Promise.all([ownerKeys.places(me.id), ownerKeys.lists(me.id), ownerKeys.aiEntries(me.id)].map((queryKey) => client.invalidateQueries({ queryKey, exact: true })));
    setBusy(false);
  };

  const undo = async (id: string, n: number) => {
    if (!(await confirmAction(t.ai.undoTitle(n), t.ai.undoBody, t.ai.undo, true))) return;
    await run(async () => t.ai.undone((await ownerApi.undoBatch(id)).removed));
  };

  return (
    <div className="sheet-body pad">
      <h2 className="sheet-title">{t.ai.reviewTitle}</h2>
      <AiWaiting />
      {batches.length === 0 ? (
        waiting === 0 && <p className="sheet-lead">{t.ai.nothing}</p>
      ) : (
        <>
          <h3 className="section-title">{t.ai.batches}</h3>
          <ul className="ai-batches">
            {batches.map(({ id, all, at }) => (
              <li key={id}>
                <p className="ai-batch-head">{t.ai.batch(new Date(at).toLocaleDateString(), all[0]!.ai!.name, all.length)}</p>
                <p className="ai-batch-names">{all.map((p) => p.name).join(t.separator)}</p>
                <div className="ai-batch-actions">
                  <button type="button" className="btn btn-plain" disabled={busy} onClick={() => void undo(id, all.length)}>
                    {t.ai.undo}
                  </button>
                  <button type="button" className="btn btn-soft" disabled={busy} onClick={() => void run(async () => (await ownerApi.confirmBatch(id), t.ai.confirmed))}>
                    {t.ai.confirmBatch}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="btn-col">
        <button type="button" className="btn btn-soft btn-block" onClick={close}>
          {t.close}
        </button>
      </div>
    </div>
  );
}

export default function AiReview() {
  return (
    <Sheet label={t.ai.reviewTitle} onClose={() => closeParams({ ar: null })} className="small-sheet">
      <Body />
    </Sheet>
  );
}
