import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import type { PlaceCandidate } from "../../shared/types";
import { t, useErrorText } from "../i18n";
import { ApiFailure, messageOf, questionApi } from "../lib/api";
import { store } from "../lib/device";
import { publicQuestionOptions } from "../lib/queries";
import { LangButton } from "../ui/LangButton";
import { PlaceSearch } from "../ui/PlaceSearch";
import { Skeleton, Spinner } from "../ui/parts";
import { NotFound } from "./NotFound";

const NAME_KEY = "osusume:friendName";

type Pick = { kind: "place"; candidate: PlaceCandidate } | { kind: "name"; name: string };
type Step = "find" | "confirm" | "write" | "thanks";

/** 友達が開く /q/:token。ほかの画面へは出られない */
export function QuestionPage({ token }: { token: string }) {
  const api = questionApi(token);
  // 質問の中身は端末に残さない（lib/persist.ts）。入力中に取り直して画面を替えないよう、戻ったときの取り直しはしない
  const loaded = useQuery({ ...publicQuestionOptions(token), refetchOnWindowFocus: false });
  const question = loaded.data ?? null;
  const [answerGone, setGone] = useState(false);
  const gone = answerGone || (loaded.error instanceof ApiFailure && loaded.error.kind === "not_found");
  const loadError = question === null && !gone ? loaded.error : null;
  const [step, setStep] = useState<Step>("find");
  const [pick, setPick] = useState<Pick | null>(null);
  const [typedName, setTypedName] = useState("");
  const [sentCount, setSentCount] = useState(0);

  if (gone) return <NotFound />;

  const again = () => {
    setPick(null);
    setTypedName("");
    setStep("find");
  };

  return (
    <div className="qpage">
      <main className="qmain">
        <LangButton className="lang-btn-corner" />
        {question === null ? (
          loadError ? (
            <div className="empty" role="alert">
              <h1 className="empty-title">{t.errors.loadTitle}</h1>
              <p className="empty-body">{messageOf(loadError)}</p>
              <button type="button" className="btn btn-primary" onClick={() => void loaded.refetch()}>
                {t.tryAgain}
              </button>
            </div>
          ) : (
            <>
              <Skeleton className="sk-q" />
              <Skeleton className="sk-search" />
            </>
          )
        ) : step === "thanks" ? (
          <div className="thanks">
            <div className="gate-emoji" aria-hidden="true">
              🙌
            </div>
            <h1>{t.question.thanks}</h1>
            <p>{t.question.sent(sentCount)}</p>
            <button type="button" className="btn btn-primary btn-lg" onClick={again}>
              {t.question.another}
            </button>
          </div>
        ) : (
          <>
            {question.ownerName && <p className="qfrom">{t.question.from(question.ownerName)}</p>}
            <h1 className="qtext">{question.body}</h1>
            {step === "find" && (
              <>
                <p className="qlead">{t.question.lead}</p>
                <PlaceSearch
                  search={api.search}
                  onPick={(candidate) => {
                    const { approximate: _, ...place } = candidate;
                    setPick({ kind: "place", candidate: place });
                    setStep("confirm");
                  }}
                  autoFocus={false}
                >
                  <NameOnly
                    onUse={(name) => {
                      setPick({ kind: "name", name });
                      setTypedName(name);
                      setStep("write");
                    }}
                  />
                </PlaceSearch>
              </>
            )}
            {step === "confirm" && pick?.kind === "place" && (
              <div className="confirm">
                <h2 className="confirm-title">{t.question.confirm}</h2>
                <div className="confirm-card">
                  <b>{pick.candidate.name}</b>
                  <span>{[pick.candidate.area, pick.candidate.address].filter(Boolean).join(t.separator)}</span>
                </div>
                <div className="btn-col">
                  <button type="button" className="btn btn-primary btn-block btn-lg" onClick={() => setStep("write")}>
                    {t.question.yes}
                  </button>
                  <button type="button" className="btn btn-plain btn-block" onClick={() => setStep("find")}>
                    {t.question.no}
                  </button>
                </div>
              </div>
            )}
            {step === "write" && pick && (
              <Write
                pick={pick}
                onBack={() => setStep("find")}
                typedName={typedName}
                onTypedName={setTypedName}
                onSend={async (friendName, comment) => {
                  const name = pick.kind === "place" ? pick.candidate.name : typedName.trim();
                  await api.answer({ friendName, comment, name, place: pick.kind === "place" ? pick.candidate : null });
                  store.set(NAME_KEY, friendName);
                  setSentCount((n) => n + 1);
                  setStep("thanks");
                }}
                onGone={() => setGone(true)}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}

function NameOnly({ onUse }: { onUse: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  if (!open)
    return (
      <button type="button" className="link-btn link-block" onClick={() => setOpen(true)}>
        {t.question.nameOnly}
      </button>
    );
  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onUse(name.trim());
      }}
    >
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder={t.question.name} aria-label={t.question.name} autoComplete="off" />
      <button type="submit" className="btn btn-soft" disabled={!name.trim()}>
        {t.question.next}
      </button>
    </form>
  );
}

function Write({
  pick,
  onBack,
  typedName,
  onTypedName,
  onSend,
  onGone,
}: {
  pick: Pick;
  onBack: () => void;
  typedName: string;
  onTypedName: (v: string) => void;
  onSend: (friendName: string, comment: string) => Promise<void>;
  onGone: () => void;
}) {
  const [friendName, setFriendName] = useState(() => store.get<string>(NAME_KEY) ?? "");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useErrorText();
  const label = pick.kind === "place" ? pick.candidate.name : typedName;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !friendName.trim() || !label.trim()) return;
    setBusy(true);
    setError("");
    try {
      await onSend(friendName.trim(), comment.trim());
    } catch (err) {
      if (err instanceof ApiFailure && err.kind === "not_found") return onGone();
      setError(messageOf(err));
      setBusy(false);
    }
  };

  return (
    <form className="qwrite" onSubmit={submit}>
      <div className="confirm-card">
        {pick.kind === "place" ? (
          <>
            <b>{pick.candidate.name}</b>
            <span>{[pick.candidate.area, pick.candidate.address].filter(Boolean).join(t.separator)}</span>
          </>
        ) : (
          <>
            <label className="field-label" htmlFor="q-shop">
              {t.question.name}
            </label>
            <input id="q-shop" className="input" value={typedName} onChange={(e) => onTypedName(e.target.value)} maxLength={100} />
          </>
        )}
        <button type="button" className="link-btn" onClick={onBack}>
          {t.question.change}
        </button>
      </div>
      <label className="field-label" htmlFor="q-comment">
        {t.question.comment}
      </label>
      <textarea id="q-comment" className="input textarea" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} placeholder={t.question.commentPlaceholder} />
      <label className="field-label" htmlFor="q-name">
        {t.question.yourName}
      </label>
      <input id="q-name" className="input" value={friendName} onChange={(e) => setFriendName(e.target.value)} maxLength={40} placeholder={t.question.yourNamePlaceholder} autoComplete="nickname" />
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={busy || !friendName.trim() || !label.trim()}>
        {busy && <Spinner />}
        {t.question.send}
      </button>
      <p className="quiet">{t.question.privacy}</p>
    </form>
  );
}
