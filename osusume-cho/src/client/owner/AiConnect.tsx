import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import type { ApiKey, NewApiKey } from "../../shared/types";
import { t } from "../i18n";
import { messageOf, ownerApi } from "../lib/api";
import { copyText, originKind } from "../lib/device";
import { keysOptions, ownerKeys, patchData } from "../lib/queries";
import { confirmAction, toast } from "../ui/feedback";
import { IconCopy } from "../ui/icons";
import { ErrorState, Skeleton } from "../ui/parts";
import { useSheetClose } from "../ui/Sheet";
import { useSession } from "./session";

/** コピーできる1行。コピーできない環境でも、長押しで選べる */
function CopyRow({ label, value }: { label: string; value: string }) {
  const copy = async () => {
    if (await copyText(value)) toast(t.link.copiedToast);
    else toast(t.link.copyByHand, "error");
  };
  return (
    <div className="ai-copy">
      <p className="ai-copy-label">{label}</p>
      <div className="ai-copy-line">
        <code>{value}</code>
        <button type="button" className="icon-btn" aria-label={t.ai.copy(label)} onClick={() => void copy()}>
          <IconCopy size={20} />
        </button>
      </div>
    </div>
  );
}

function Made({ made }: { made: NewApiKey }) {
  const url = `${location.origin}/mcp`;
  const value = `Bearer ${made.token}`;
  const header = `Authorization: ${value}`;
  const command = `claude mcp add --transport http osusume-cho ${url} --header "${header}"`;
  return (
    <div className="ai-made">
      <p className="sheet-lead">{t.ai.made}</p>
      <p className="note-warn">{t.ai.secret}</p>
      {originKind() === "local" && <p className="note-warn">{t.ai.local}</p>}
      <h3 className="section-title ai-app-title">{t.ai.claudeApp}</h3>
      <ol className="ai-steps">
        {t.ai.claudeSteps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <CopyRow label={t.ai.url} value={url} />
      <CopyRow label={t.ai.headerValue} value={value} />
      <CopyRow label={t.ai.claude} value={command} />
      <CopyRow label={t.ai.agent} value={t.ai.agentPrompt(url, header, command)} />
    </div>
  );
}

export default function AiConnect() {
  const { me } = useSession();
  const client = useQueryClient();
  const close = useSheetClose();
  const list = useQuery(keysOptions(me.id));
  const change = (next: (all: ApiKey[]) => ApiKey[]) => patchData(client, ownerKeys.keys(me.id), next);
  const [made, setMade] = useState<NewApiKey | null>(null);
  const [name, setName] = useState("Claude");
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast(messageOf(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const create = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const created = await ownerApi.createKey(name.trim());
      const { token: _, ...key } = created;
      await change((all) => [key, ...all]);
      setMade(created);
    });
  };

  const setCanEdit = (key: ApiKey, canEdit: boolean) =>
    void run(async () => {
      await ownerApi.setKeyEdit(key.id, canEdit);
      await change((all) => all.map((k) => (k.id === key.id ? { ...k, canEdit } : k)));
    });

  const stop = async (key: ApiKey) => {
    if (!(await confirmAction(t.ai.stopTitle(key.name), t.ai.stopBody, t.ai.stop, true))) return;
    await run(async () => {
      await ownerApi.stopKey(key.id);
      await change((all) => all.filter((k) => k.id !== key.id));
      if (made?.id === key.id) setMade(null);
      toast(t.ai.stopped);
    });
  };

  return (
    <div className="sheet-body pad">
      <h2 className="sheet-title">{t.ai.title}</h2>
      <p className="sheet-lead">{t.ai.lead}</p>
      {made ? (
        <Made made={made} />
      ) : (
        <form className="inline-form" onSubmit={create}>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label={t.ai.nameLabel} enterKeyHint="done" autoComplete="off" />
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
            {t.ai.makeKey}
          </button>
        </form>
      )}
      <h3 className="section-title">{t.ai.examples}</h3>
      <CopyRow label={`${t.ai.examples} 1`} value={t.ai.example1} />
      <CopyRow label={`${t.ai.examples} 2`} value={t.ai.example2} />
      <h3 className="section-title">{t.ai.keys}</h3>
      {list.data === undefined ? (
        list.error ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <Skeleton className="sk-row" />
        )
      ) : list.data.length === 0 ? (
        <p className="section-lead">{t.ai.none}</p>
      ) : (
        <ul className="rows">
          {list.data.map((key) => (
            <li key={key.id} className="ai-key">
              <div className="row">
                <span className="row-col">
                  <span className="row-main row-wrap">{key.name}</span>
                  <span className="row-sub">{key.lastUsedAt ? t.ai.lastUsed(new Date(key.lastUsedAt).toLocaleDateString()) : t.ai.unused}</span>
                </span>
                <button type="button" className="btn btn-soft" disabled={busy} aria-label={t.ai.stopFor(key.name)} onClick={() => void stop(key)}>
                  {t.ai.stop}
                </button>
              </div>
              <label className="ai-edit">
                <input type="checkbox" checked={key.canEdit} disabled={busy} onChange={(e) => setCanEdit(key, e.target.checked)} />
                {t.ai.canEdit}
              </label>
            </li>
          ))}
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
