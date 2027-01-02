import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import type { Invitation, NewInvitation } from "../../shared/types";
import { t } from "../i18n";
import { messageOf, ownerApi } from "../lib/api";
import { daysLeft } from "../lib/format";
import { invitationsOptions, ownerKeys, patchData } from "../lib/queries";
import { confirmAction, toast } from "../ui/feedback";
import { ErrorState, LinkBox, Skeleton } from "../ui/parts";
import { Sheet, useSheetClose } from "../ui/Sheet";
import { useSession } from "./session";

type State = { kind: "used" | "expired" | "unused"; label: string };
function stateOf({ usedAt, expiresAt }: Invitation): State {
  if (usedAt) return { kind: "used", label: t.invitations.used };
  if (new Date(expiresAt).getTime() <= Date.now()) return { kind: "expired", label: t.invitations.expired };
  return { kind: "unused", label: t.invitations.unused(daysLeft(expiresAt)) };
}

export function Invitations({ onClose }: { onClose: () => void }) {
  return (
    <Sheet label={t.invitations.title} onClose={onClose} className="small-sheet">
      <Body />
    </Sheet>
  );
}

function Body() {
  const { me } = useSession();
  const client = useQueryClient();
  const close = useSheetClose();
  const list = useQuery(invitationsOptions(me.id));
  const change = (next: (all: Invitation[]) => Invitation[]) => patchData(client, ownerKeys.invitations(me.id), next);
  const [made, setMade] = useState<NewInvitation | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const created = await ownerApi.createInvitation(name.trim());
      const { token: _, ...invitation } = created;
      await change((all) => [invitation, ...all]);
      setMade(created);
      setName("");
    } catch (error) {
      toast(messageOf(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (invitation: Invitation) => {
    const expired = stateOf(invitation).kind === "expired";
    if (!expired && !(await confirmAction(t.invitations.cancelTitle, t.invitations.cancelBody, t.invitations.cancel, true))) return;
    setBusy(true);
    try {
      await ownerApi.cancelInvitation(invitation.id);
      await change((all) => all.filter((i) => i.id !== invitation.id));
      if (made?.id === invitation.id) setMade(null);
      toast(expired ? t.invitations.removed : t.invitations.cancelled);
    } catch (error) {
      toast(messageOf(error), "error");
      // 先に使われていたかもしれない
      void list.refetch();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sheet-body pad">
      <h2 className="sheet-title">{t.invitations.title}</h2>
      {made ? (
        <>
          <p className="sheet-lead">{t.invitations.made(made.name)}</p>
          <LinkBox url={`${location.origin}/join/${made.token}`} shareTitle={t.invitations.shareTitle} shownOnce />
          <button type="button" className="link-btn" onClick={() => setMade(null)}>
            {t.invitations.another}
          </button>
        </>
      ) : (
        <>
          <p className="sheet-lead">{t.invitations.lead}</p>
          <form className="inline-form" onSubmit={create}>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t.invitations.memo} maxLength={40} aria-label={t.invitations.memoLabel} enterKeyHint="done" autoComplete="off" />
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {t.create}
            </button>
          </form>
        </>
      )}
      {list.data === undefined ? (
        list.error ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <Skeleton className="sk-row" />
        )
      ) : (
        <ul className="rows">
          {list.data.map((invitation) => {
            const { kind, label } = stateOf(invitation);
            const who = invitation.name || t.invitations.noMemo;
            return (
              <li key={invitation.id}>
                <div className="row">
                  <span className="row-col">
                    <span className="row-main row-wrap">{who}</span>
                    <span className="row-sub">{label}</span>
                  </span>
                  {kind !== "used" && (
                    <button type="button" className="btn btn-soft" disabled={busy} onClick={() => void remove(invitation)} aria-label={kind === "expired" ? t.invitations.removeFor(who) : t.invitations.cancelFor(who)}>
                      {kind === "expired" ? t.invitations.remove : t.invitations.cancel}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="btn-col">
        <button type="button" className="btn btn-soft btn-block" onClick={close}>
          {t.close}
        </button>
      </div>
    </div>
  );
}
