import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import type { FriendLink, Question, ReceivedBook } from "../../shared/types";
import { t } from "../i18n";
import { ApiFailure, messageOf, ownerApi } from "../lib/api";
import { copyText } from "../lib/device";
import { daysLeft } from "../lib/format";
import { closeParams, navigate, openParams, useBackToClose, useParams } from "../lib/nav";
import { ownerKeys, patchData, receivedOptions, savedListsOptions } from "../lib/queries";
import { confirmAction, toast } from "../ui/feedback";
import { IconBack, IconChevron, IconCopy, IconEye } from "../ui/icons";
import { EmptyState, ErrorState, LinkBox, Skeleton, toneOf } from "../ui/parts";
import { Sheet, useSheetClose } from "../ui/Sheet";
import { Invitations } from "./Invitations";
import { useSession } from "./session";
import { SharedLists } from "./ShareList";
import { useFriends, useOwnerActions, useQuestions } from "./store";

const friendUrl = (f: FriendLink) => `${location.origin}/b/${f.token}`;
const questionUrl = (q: Question) => `${location.origin}/q/${q.token}`;

function questionState(q: Question): { open: boolean; label: string } {
  if (q.closedAt) return { open: false, label: t.questions.closed };
  const left = daysLeft(q.expiresAt);
  if (new Date(q.expiresAt).getTime() <= Date.now()) return { open: false, label: t.questions.expired };
  if (q.answerCount >= 20) return { open: false, label: t.questions.full };
  return { open: true, label: left <= 1 ? t.questions.lastDay : t.questions.daysLeft(left) };
}

/** この帳面の持ち主の id（src/worker/domain/login.ts の LOCAL_BOOK）。招待の入口を見せるかどうかだけに使い、許可はサーバーが確かめる */
const BOOK_OWNER = "owner";
type Sub = "share" | "ask";

/** 友達のおすすめ。ここに並ぶのは受け取った帳面で、自分の地図には混ぜない */
export function Friends({ onGoWant }: { onGoWant: () => void }) {
  const params = useParams();
  const sub = params.get("sub");
  const open: Sub | null = sub === "share" || sub === "ask" ? sub : null;

  return (
    <>
      <div className="panel" data-active={!open} inert={!!open} aria-hidden={!!open}>
        <Received active={params.get("tab") === "friends"} />
      </div>
      {open && (
        <div className="panel panel-open">
          <div className="page-scroll">
            <div className="sub-head">
              <button type="button" className="icon-btn" aria-label={t.back} onClick={() => closeParams({ sub: null })}>
                <IconBack />
              </button>
              <h1 className="sub-title">{open === "share" ? t.friends.share : t.questions.title}</h1>
            </div>
            {open === "share" ? <Links /> : <Questions onGoWant={onGoWant} />}
          </div>
        </div>
      )}
    </>
  );
}

function Received({ active }: { active: boolean }) {
  const { me } = useSession();
  const client = useQueryClient();
  const query = useQuery(receivedOptions(me.id));
  const books = query.data;
  const [editing, setEditing] = useState(false);
  const [inviting, setInviting] = useState(false);
  useBackToClose(inviting, () => setInviting(false));

  const savedQuery = useQuery(savedListsOptions(me.id));
  const saved = savedQuery.data ?? [];

  // タブを開くたびに取り直す。止められた帳面は、すぐ消える
  const { refetch } = query;
  const refetchSaved = savedQuery.refetch;
  useEffect(() => {
    if (!active) return;
    void refetch({ cancelRefetch: false });
    void refetchSaved({ cancelRefetch: false });
  }, [active, refetch, refetchSaved]);

  const openBook = async (book: ReceivedBook) => {
    try {
      const { token } = await ownerApi.receivedLink(book.id);
      navigate(`/b/${encodeURIComponent(token)}?from=friends`);
    } catch (error) {
      toast(error instanceof ApiFailure && error.kind === "not_found" ? t.friends.gone : messageOf(error), "error");
      void refetch();
    }
  };

  const remove = async (book: ReceivedBook, name: string) => {
    if (!(await confirmAction(t.friends.removeTitle(name), t.friends.removeBody, t.friends.remove, true))) return;
    try {
      await ownerApi.removeReceived(book.id);
      await patchData<ReceivedBook[]>(client, ownerKeys.received(me.id), (all) => all.filter((b) => b.id !== book.id));
    } catch (error) {
      toast(messageOf(error), "error");
    }
  };

  return (
    <div className="page-scroll">
      <div className="friends-head">
        <h1 className="page-title">{t.friends.title}</h1>
        {me.id === BOOK_OWNER && (
          <button type="button" className="btn btn-soft" onClick={() => setInviting(true)}>
            {t.friends.invite}
          </button>
        )}
      </div>

      {books === undefined ? (
        query.error ? (
          <ErrorState error={query.error} onRetry={() => void refetch()} />
        ) : (
          <Skeleton className="sk-row" />
        )
      ) : books.length === 0 && saved.length > 0 ? null : books.length === 0 ? (
        <EmptyState emoji="💌" title={t.friends.emptyTitle}>
          <p>{t.friends.emptyBody}</p>
        </EmptyState>
      ) : (
        <>
          <ul className="friend-list">
            {books.map((book) => {
              const name = book.name || t.friends.noName;
              return (
                <li key={book.id} className="friend-block">
                  <button type="button" className="friend-open" disabled={editing} onClick={() => void openBook(book)}>
                    <span className="friend-initial" data-tone={toneOf(book.name)} aria-hidden="true">
                      {[...name][0]}
                    </span>
                    <span className="row-col">
                      <span className="row-main row-wrap">{name}</span>
                      <span className="row-sub">{t.friends.places(book.places)}</span>
                    </span>
                    {!editing && book.added > 0 && <span className="friend-new">{t.friends.added(book.added)}</span>}
                    {!editing && <IconChevron size={18} className="row-chev" />}
                    {book.photoIds.length > 0 && (
                      <span className="friend-photos">
                        {book.photoIds.map((id) => (
                          <img key={id} className="thumb" src={ownerApi.receivedPhotoUrl(book.id, id)} alt="" loading="lazy" decoding="async" />
                        ))}
                      </span>
                    )}
                  </button>
                  {editing && (
                    <button type="button" className="btn btn-soft friend-remove" aria-label={t.friends.removeFor(name)} onClick={() => void remove(book, name)}>
                      {t.friends.remove}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <button type="button" className="link-btn friend-edit" onClick={() => setEditing((on) => !on)}>
            {editing ? t.friends.done : t.friends.edit}
          </button>
        </>
      )}

      {savedQuery.data === undefined && savedQuery.error && <ErrorState error={savedQuery.error} onRetry={() => void refetchSaved()} />}
      {saved.length > 0 && (
        <section className="section" aria-labelledby="sec-saved">
          <h2 id="sec-saved" className="section-title">
            {t.savedList.title}
          </h2>
          <ul className="friend-list">
            {saved.map((item) => (
              <li key={item.listId} className="friend-block">
                <button type="button" className="friend-open" onClick={() => openParams({ sv: item.listId })}>
                  <span className="row-col">
                    <span className="row-main row-wrap">{item.live ? item.live.name : t.savedList.gone}</span>
                    <span className="row-sub">
                      {[item.live?.ownerName, item.live && t.places(item.live.places), item.memos > 0 && t.savedList.memos(item.memos)].filter(Boolean).join(t.separator)}
                    </span>
                  </span>
                  <IconChevron size={18} className="row-chev" />
                  {item.live && item.live.photoIds.length > 0 && (
                    <span className="friend-photos">
                      {item.live.photoIds.map((id) => (
                        <img key={id} className="thumb" src={ownerApi.savedPhotoUrl(item.listId, id, "small")} alt="" loading="lazy" decoding="async" />
                      ))}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ul className="rows">
        <li>
          <button type="button" className="row" onClick={() => openParams({ ls: "pick" })}>
            <span className="row-col">
              <span className="row-main">{t.listShare.entry}</span>
              <span className="row-sub">{t.listShare.entryHint}</span>
            </span>
            <IconChevron size={18} className="row-chev" />
          </button>
        </li>
        <SubRow sub="share" title={t.friends.share} hint={t.friends.shareHint} />
        <SubRow sub="ask" title={t.friends.ask} hint={t.friends.askHint} />
      </ul>

      {inviting && <Invitations onClose={() => setInviting(false)} />}
    </div>
  );
}

function SubRow({ sub, title, hint }: { sub: Sub; title: string; hint: string }) {
  return (
    <li>
      <button type="button" className="row" onClick={() => openParams({ sub })}>
        <span className="row-col">
          <span className="row-main">{title}</span>
          <span className="row-sub">{hint}</span>
        </span>
        <IconChevron size={18} className="row-chev" />
      </button>
    </li>
  );
}

/** 見せるリンクの管理。だれに見せているかと、作る・止める */
function Links() {
  const friends = useFriends();
  const [friend, setFriend] = useState<FriendLink | null>(null);
  const liveFriend = friend && friends.data?.find((f) => f.id === friend.id);

  return (
    <>
      <button type="button" className="preview-link" onClick={() => navigate("/preview")}>
        <IconEye />
        <span>
          <b>{t.friends.previewTitle}</b>
          <small>{t.friends.previewBody}</small>
        </span>
        <IconChevron size={18} />
      </button>

      <SharedLists />

      <section className="section" aria-labelledby="sec-friends">
        <h2 id="sec-friends" className="section-title">
          {t.friends.linksTitle}
        </h2>
        <p className="section-lead">{t.friends.linksLead}</p>
        <FriendForm />
        {friends.data === undefined ? (
          friends.error ? (
            <ErrorState error={friends.error} onRetry={() => void friends.refetch()} />
          ) : (
            <Skeleton className="sk-row" />
          )
        ) : friends.data.length === 0 ? (
          <p className="muted-pad">{t.friends.noLinks}</p>
        ) : (
          <ul className="rows">
            {[...friends.data].sort((a, b) => Number(!!a.revokedAt) - Number(!!b.revokedAt)).map((f) => (
              <li key={f.id}>
                <div className="row row-split">
                  <button type="button" className="row-hit" onClick={() => setFriend(f)}>
                    <span className="row-main">{f.name}</span>
                    <span className={`pill ${f.revokedAt ? "pill-off" : "pill-on"}`}>{f.revokedAt ? t.friends.off : t.friends.on}</span>
                  </button>
                  {!f.revokedAt && <CopyIcon url={friendUrl(f)} label={t.friends.copyFor(f.name)} />}
                  <button type="button" className="icon-btn" onClick={() => setFriend(f)} aria-label={t.friends.detailsFor(f.name)}>
                    <IconChevron size={18} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {liveFriend && <FriendSheet friend={liveFriend} onClose={() => setFriend(null)} />}
    </>
  );
}

/** 教えてリンク */
function Questions({ onGoWant }: { onGoWant: () => void }) {
  const questions = useQuestions();
  const [question, setQuestion] = useState<Question | null>(null);
  // 一覧の最初の読み込み中に作った質問は、読み込みを待たずにシートを開く
  const liveQuestion = question && (questions.data ? questions.data.find((q) => q.id === question.id) : question);

  return (
    <>
      <section aria-label={t.questions.title}>
        <p className="section-lead">{t.questions.lead}</p>
        <QuestionForm onCreated={(q) => setQuestion(q)} />
        {questions.data === undefined ? (
          questions.error ? (
            <ErrorState error={questions.error} onRetry={() => void questions.refetch()} />
          ) : (
            <Skeleton className="sk-row" />
          )
        ) : questions.data.length === 0 ? (
          <EmptyState emoji="🙋" title={t.questions.emptyTitle}>
            <p>{t.questions.emptyBody}</p>
          </EmptyState>
        ) : (
          <ul className="rows">
            {questions.data.map((q) => {
              const s = questionState(q);
              return (
                <li key={q.id}>
                  <div className="row row-split">
                    <button type="button" className="row-hit row-hit-col" onClick={() => setQuestion(q)}>
                      <span className="row-main row-wrap">{q.body}</span>
                      <span className="row-sub">
                        <span className={`pill ${s.open ? "pill-on" : "pill-off"}`}>{s.label}</span>
                        <span>{t.questions.answers(q.answerCount)}</span>
                      </span>
                    </button>
                    {s.open && <CopyIcon url={questionUrl(q)} label={t.questions.copy} />}
                    <button type="button" className="icon-btn" onClick={() => setQuestion(q)} aria-label={t.questions.details}>
                      <IconChevron size={18} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {liveQuestion && (
        <QuestionSheet
          question={liveQuestion}
          onClose={() => setQuestion(null)}
          onSeeAnswers={() => {
            setQuestion(null);
            onGoWant();
          }}
        />
      )}
    </>
  );
}

function CopyIcon({ url, label }: { url: string; label: string }) {
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={label}
      onClick={async () => {
        if (await copyText(url)) toast(t.link.copiedToast);
        else toast(t.link.copyByHandInside, "error");
      }}
    >
      <IconCopy size={20} />
    </button>
  );
}

function FriendForm() {
  const actions = useOwnerActions();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const created = await ownerApi.createFriend(name.trim());
      await actions.changeFriends((list) => [created, ...list]);
      setName("");
      toast(t.friends.made(created.name));
    } catch (error) {
      toast(messageOf(error), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="inline-form" onSubmit={submit}>
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t.friends.name} maxLength={40} aria-label={t.friends.name} enterKeyHint="done" autoComplete="off" />
      <button type="submit" className="btn btn-primary" disabled={!name.trim() || busy}>
        {t.create}
      </button>
    </form>
  );
}

function QuestionForm({ onCreated }: { onCreated: (q: Question) => void }) {
  const actions = useOwnerActions();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    try {
      const created = await ownerApi.createQuestion(body.trim());
      await actions.changeQuestions((list) => [created, ...list]);
      setBody("");
      onCreated(created);
    } catch (error) {
      toast(messageOf(error), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="inline-form" onSubmit={submit}>
      <input className="input" value={body} onChange={(e) => setBody(e.target.value)} placeholder={t.questions.placeholder} maxLength={200} aria-label={t.questions.label} enterKeyHint="done" autoComplete="off" />
      <button type="submit" className="btn btn-primary" disabled={!body.trim() || busy}>
        {t.create}
      </button>
    </form>
  );
}

function FriendBody({ friend }: { friend: FriendLink }) {
  const actions = useOwnerActions();
  const close = useSheetClose();
  const [busy, setBusy] = useState(false);

  const act = async (action: "revoke" | "reissue") => {
    setBusy(true);
    try {
      const updated = await ownerApi.friendAction(friend.id, action);
      await actions.changeFriends((list) => list.map((f) => (f.id === updated.id ? updated : f)));
      toast(action === "revoke" ? t.friends.stopped : t.friends.renewed);
    } catch (error) {
      toast(messageOf(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (await confirmAction(t.friends.stopTitle(friend.name), t.friends.stopBody, t.friends.stopConfirm, true)) void act("revoke");
  };
  const reissue = async () => {
    if (await confirmAction(t.friends.renewTitle, t.friends.renewBody, t.friends.renew)) void act("reissue");
  };

  return (
    <div className="sheet-body pad">
      <h2 className="sheet-title">{t.friends.nameTitle(friend.name)}</h2>
      {friend.revokedAt ? (
        <>
          <p className="sheet-lead">{t.friends.stoppedLead}</p>
          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void act("reissue")}>
            {t.friends.renewAndShow}
          </button>
        </>
      ) : (
        <>
          <p className="sheet-lead">{t.friends.activeLead}</p>
          <LinkBox url={friendUrl(friend)} shareTitle={t.appName} />
          <div className="btn-col">
            <button type="button" className="btn btn-plain btn-block btn-stack" disabled={busy} onClick={revoke}>
              {t.friends.stop}
              <span className="btn-hint">{t.friends.stopHint}</span>
            </button>
            <button type="button" className="btn btn-plain btn-block btn-stack" disabled={busy} onClick={reissue}>
              {t.friends.renew}
              <span className="btn-hint">{t.friends.renewHint}</span>
            </button>
            <button type="button" className="btn btn-soft btn-block" onClick={close}>
              {t.close}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function FriendSheet({ friend, onClose }: { friend: FriendLink; onClose: () => void }) {
  return (
    <Sheet label={t.friends.linkOf(friend.name)} onClose={onClose} className="small-sheet">
      <FriendBody friend={friend} />
    </Sheet>
  );
}

function QuestionBody({ question, onSeeAnswers }: { question: Question; onSeeAnswers: () => void }) {
  const actions = useOwnerActions();
  const close = useSheetClose();
  const s = questionState(question);
  const [busy, setBusy] = useState(false);
  const closeQuestion = async () => {
    if (!(await confirmAction(t.questions.closeTitle, t.questions.closeBody, t.questions.close, true))) return;
    setBusy(true);
    try {
      const updated = await ownerApi.closeQuestion(question.id);
      await actions.changeQuestions((list) => list.map((q) => (q.id === updated.id ? updated : q)));
      toast(t.questions.closed);
    } catch (error) {
      toast(messageOf(error), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sheet-body pad">
      <h2 className="sheet-title sheet-title-q">{question.body}</h2>
      <p className="sheet-lead">
        <span className={`pill ${s.open ? "pill-on" : "pill-off"}`}>{s.label}</span> {t.questions.answers(question.answerCount)}
      </p>
      {s.open ? (
        <>
          <LinkBox url={questionUrl(question)} shareTitle={t.questions.shareTitle} />
          <p className="section-lead">{t.questions.openLead}</p>
        </>
      ) : (
        <p className="sheet-lead">{t.questions.closedLead}</p>
      )}
      <div className="btn-col">
        {question.answerCount > 0 && (
          <button type="button" className="btn btn-primary btn-block" onClick={onSeeAnswers}>
            {t.questions.seeAnswers}
          </button>
        )}
        {s.open && (
          <button type="button" className="btn btn-plain btn-block" disabled={busy} onClick={closeQuestion}>
            {t.questions.close}
          </button>
        )}
        <button type="button" className="btn btn-soft btn-block" onClick={close}>
          {t.close}
        </button>
      </div>
    </div>
  );
}

function QuestionSheet({ question, onClose, onSeeAnswers }: { question: Question; onClose: () => void; onSeeAnswers: () => void }) {
  return (
    <Sheet label={t.questions.title} onClose={onClose} className="small-sheet">
      <QuestionBody question={question} onSeeAnswers={onSeeAnswers} />
    </Sheet>
  );
}

