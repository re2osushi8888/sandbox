import { type FormEvent, useEffect, useState } from "react";
import type { PlaceCandidate, PublicQuestion } from "../../shared/types";
import { ApiFailure, messageOf, questionApi } from "../lib/api";
import { store } from "../lib/device";
import { PlaceSearch } from "../ui/PlaceSearch";
import { Skeleton, Spinner } from "../ui/parts";
import { NotFound } from "./NotFound";

const NAME_KEY = "osusume:friendName";

type Pick = { kind: "place"; candidate: PlaceCandidate } | { kind: "name"; name: string };
type Step = "find" | "confirm" | "write" | "thanks";

/** 友達が開く /q/:token。ほかの画面へは出られない */
export function QuestionPage({ token }: { token: string }) {
  const api = questionApi(token);
  const [question, setQuestion] = useState<PublicQuestion | null>(null);
  const [gone, setGone] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [step, setStep] = useState<Step>("find");
  const [pick, setPick] = useState<Pick | null>(null);
  const [typedName, setTypedName] = useState("");
  const [sentCount, setSentCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError(null);
    api.get(controller.signal).then(
      setQuestion,
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiFailure && error.kind === "not_found") setGone(true);
        else setLoadError(error);
      },
    );
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  if (gone) return <NotFound />;

  const again = () => {
    setPick(null);
    setTypedName("");
    setStep("find");
  };

  return (
    <div className="qpage">
      <main className="qmain">
        {question === null ? (
          loadError ? (
            <div className="empty" role="alert">
              <h1 className="empty-title">読み込めませんでした</h1>
              <p className="empty-body">{messageOf(loadError)}</p>
              <button type="button" className="btn btn-primary" onClick={() => setAttempt((n) => n + 1)}>
                もう一度試す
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
            <h1>ありがとう！</h1>
            <p>教えてくれたお店は、質問した人に届きました。{sentCount > 1 && `（${sentCount}件目）`}</p>
            <button type="button" className="btn btn-primary btn-lg" onClick={again}>
              もう1つ教える
            </button>
          </div>
        ) : (
          <>
            {question.ownerName && <p className="qfrom">{question.ownerName}さんからの質問</p>}
            <h1 className="qtext">{question.body}</h1>
            {step === "find" && (
              <>
                <p className="qlead">お店の名前か、Google マップのリンクを入れてください。</p>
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
                <h2 className="confirm-title">この店ですか？</h2>
                <div className="confirm-card">
                  <b>{pick.candidate.name}</b>
                  <span>{[pick.candidate.area, pick.candidate.address].filter(Boolean).join(" ・ ")}</span>
                </div>
                <div className="btn-col">
                  <button type="button" className="btn btn-primary btn-block btn-lg" onClick={() => setStep("write")}>
                    はい、この店です
                  </button>
                  <button type="button" className="btn btn-plain btn-block" onClick={() => setStep("find")}>
                    ちがう店を探す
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
        見つからないので、店名だけで送る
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
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="店名" aria-label="店名" autoComplete="off" />
      <button type="submit" className="btn btn-soft" disabled={!name.trim()}>
        次へ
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
  const [error, setError] = useState<string | null>(null);
  const label = pick.kind === "place" ? pick.candidate.name : typedName;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !friendName.trim() || !label.trim()) return;
    setBusy(true);
    setError(null);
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
            <span>{[pick.candidate.area, pick.candidate.address].filter(Boolean).join(" ・ ")}</span>
          </>
        ) : (
          <>
            <label className="field-label" htmlFor="q-shop">
              店名
            </label>
            <input id="q-shop" className="input" value={typedName} onChange={(e) => onTypedName(e.target.value)} maxLength={100} />
          </>
        )}
        <button type="button" className="link-btn" onClick={onBack}>
          店を選び直す
        </button>
      </div>
      <label className="field-label" htmlFor="q-comment">
        おすすめの一言
      </label>
      <textarea id="q-comment" className="input textarea" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} placeholder="どこがよかった？（なくても送れます）" />
      <label className="field-label" htmlFor="q-name">
        お名前
      </label>
      <input id="q-name" className="input" value={friendName} onChange={(e) => setFriendName(e.target.value)} maxLength={40} placeholder="ニックネームでもOK" autoComplete="nickname" />
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={busy || !friendName.trim() || !label.trim()}>
        {busy && <Spinner />}
        送る
      </button>
      <p className="quiet">質問した人だけに見えます</p>
    </form>
  );
}
