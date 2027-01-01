import { type FormEvent, useState } from "react";
import type { FriendLink, Question } from "../../shared/types";
import { messageOf, ownerApi } from "../lib/api";
import { copyText } from "../lib/device";
import { daysLeft } from "../lib/format";
import { navigate } from "../lib/nav";
import { confirmAction, toast } from "../ui/feedback";
import { IconChevron, IconCopy, IconEye } from "../ui/icons";
import { EmptyState, ErrorState, LinkBox, Skeleton } from "../ui/parts";
import { Sheet, useSheetClose } from "../ui/Sheet";
import { useFriends, useOwnerActions, useQuestions } from "./store";

const friendUrl = (f: FriendLink) => `${location.origin}/b/${f.token}`;
const questionUrl = (q: Question) => `${location.origin}/q/${q.token}`;

function questionState(q: Question): { open: boolean; label: string } {
  if (q.closedAt) return { open: false, label: "締め切りました" };
  const left = daysLeft(q.expiresAt);
  if (new Date(q.expiresAt).getTime() <= Date.now()) return { open: false, label: "期限が切れました" };
  if (q.answerCount >= 20) return { open: false, label: "回答がいっぱいです" };
  return { open: true, label: left <= 1 ? "今日まで" : `あと${left}日` };
}

export function Friends({ onGoWant }: { onGoWant: () => void }) {
  const friends = useFriends();
  const questions = useQuestions();
  const [friend, setFriend] = useState<FriendLink | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);

  const liveFriend = friend && friends.data?.find((f) => f.id === friend.id);
  // 一覧の最初の読み込み中に作った質問は、読み込みを待たずにシートを開く
  const liveQuestion = question && (questions.data ? questions.data.find((q) => q.id === question.id) : question);

  return (
    <div className="page-scroll">
      <h1 className="page-title page-title-pad">友達</h1>

      <button type="button" className="preview-link" onClick={() => navigate("/preview")}>
        <IconEye />
        <span>
          <b>友達からの見え方を確認</b>
          <small>友達に見える内容を、そのまま開きます</small>
        </span>
        <IconChevron size={18} />
      </button>

      <section className="section" aria-labelledby="sec-friends">
        <h2 id="sec-friends" className="section-title">
          見せるリンク
        </h2>
        <p className="section-lead">友達ごとに1本。「行った」で「友達みんな」にした場所だけが見えます。</p>
        <FriendForm />
        {friends.data === undefined ? (
          friends.error ? (
            <ErrorState error={friends.error} onRetry={() => void friends.refetch()} />
          ) : (
            <Skeleton className="sk-row" />
          )
        ) : friends.data.length === 0 ? (
          <p className="muted-pad">まだ友達リンクはありません。名前を入れて作ります。</p>
        ) : (
          <ul className="rows">
            {[...friends.data].sort((a, b) => Number(!!a.revokedAt) - Number(!!b.revokedAt)).map((f) => (
              <li key={f.id}>
                <div className="row row-split">
                  <button type="button" className="row-hit" onClick={() => setFriend(f)}>
                    <span className="row-main">{f.name}</span>
                    <span className={`pill ${f.revokedAt ? "pill-off" : "pill-on"}`}>{f.revokedAt ? "止めています" : "見せています"}</span>
                  </button>
                  {!f.revokedAt && <CopyIcon url={friendUrl(f)} label={`${f.name}さんのリンクをコピー`} />}
                  <button type="button" className="icon-btn" onClick={() => setFriend(f)} aria-label={`${f.name}さんのリンクの詳細`}>
                    <IconChevron size={18} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="sec-questions">
        <h2 id="sec-questions" className="section-title">
          教えてリンク
        </h2>
        <p className="section-lead">質問を送ると、友達がおすすめの店を教えてくれます。答えは「行きたい」に入ります。</p>
        <QuestionForm onCreated={(q) => setQuestion(q)} />
        {questions.data === undefined ? (
          questions.error ? (
            <ErrorState error={questions.error} onRetry={() => void questions.refetch()} />
          ) : (
            <Skeleton className="sk-row" />
          )
        ) : questions.data.length === 0 ? (
          <EmptyState emoji="🙋" title="まだ質問がありません">
            <p>「渋谷でランチ、どこがいい？」のように聞いてみましょう。</p>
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
                        <span>回答 {q.answerCount}件</span>
                      </span>
                    </button>
                    {s.open && <CopyIcon url={questionUrl(q)} label="質問のリンクをコピー" />}
                    <button type="button" className="icon-btn" onClick={() => setQuestion(q)} aria-label="質問の詳細">
                      <IconChevron size={18} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {liveFriend && <FriendSheet friend={liveFriend} onClose={() => setFriend(null)} />}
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
    </div>
  );
}

function CopyIcon({ url, label }: { url: string; label: string }) {
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={label}
      onClick={async () => {
        if (await copyText(url)) toast("リンクをコピーしました");
        else toast("詳細を開いて、欄を長押ししてコピーしてください", "error");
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
      toast(`${created.name}さんのリンクを作りました`);
    } catch (error) {
      toast(messageOf(error), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="inline-form" onSubmit={submit}>
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="友達の名前" maxLength={40} aria-label="友達の名前" enterKeyHint="done" autoComplete="off" />
      <button type="submit" className="btn btn-primary" disabled={!name.trim() || busy}>
        作る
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
      <input className="input" value={body} onChange={(e) => setBody(e.target.value)} placeholder="例: 渋谷でランチ、どこがいい？" maxLength={200} aria-label="友達への質問" enterKeyHint="done" autoComplete="off" />
      <button type="submit" className="btn btn-primary" disabled={!body.trim() || busy}>
        作る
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
      toast(action === "revoke" ? "リンクを止めました" : "新しいリンクにしました");
    } catch (error) {
      toast(messageOf(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (await confirmAction(`${friend.name}さんへのリンクを止めますか？`, "止めると、そのリンクからは何も見えなくなります。", "止める", true)) void act("revoke");
  };
  const reissue = async () => {
    if (await confirmAction("リンクを再発行しますか？", "古いリンクはすぐ使えなくなります。友達には新しいリンクを送り直してください。", "再発行する")) void act("reissue");
  };

  return (
    <div className="sheet-body pad">
      <h2 className="sheet-title">{friend.name}さん</h2>
      {friend.revokedAt ? (
        <>
          <p className="sheet-lead">このリンクは止めています。もう一度見せるには、再発行します。</p>
          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void act("reissue")}>
            再発行して見せる
          </button>
        </>
      ) : (
        <>
          <p className="sheet-lead">このリンクを開くと、「友達みんな」に公開した場所が見えます。</p>
          <LinkBox url={friendUrl(friend)} shareTitle="おすすめ帳" />
          <div className="btn-col">
            <button type="button" className="btn btn-plain btn-block btn-stack" disabled={busy} onClick={revoke}>
              リンクを止める
              <span className="btn-hint">いまのリンクを開けなくします。</span>
            </button>
            <button type="button" className="btn btn-plain btn-block btn-stack" disabled={busy} onClick={reissue}>
              再発行する
              <span className="btn-hint">新しいリンクに替えます。古いリンクはすぐ開けなくなります。</span>
            </button>
            <button type="button" className="btn btn-soft btn-block" onClick={close}>
              閉じる
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function FriendSheet({ friend, onClose }: { friend: FriendLink; onClose: () => void }) {
  return (
    <Sheet label={`${friend.name}さんのリンク`} onClose={onClose} className="small-sheet">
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
    if (!(await confirmAction("この質問を締め切りますか？", "締め切ると、友達はもう答えられません。これまでの答えは残ります。", "締め切る", true))) return;
    setBusy(true);
    try {
      const updated = await ownerApi.closeQuestion(question.id);
      await actions.changeQuestions((list) => list.map((q) => (q.id === updated.id ? updated : q)));
      toast("締め切りました");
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
        <span className={`pill ${s.open ? "pill-on" : "pill-off"}`}>{s.label}</span> 回答 {question.answerCount}件
      </p>
      {s.open ? (
        <>
          <LinkBox url={questionUrl(question)} shareTitle="おすすめを教えてください" />
          <p className="section-lead">開いた友達は、この質問と自分の名前だけが見えます。答えは14日以内に届きます。</p>
        </>
      ) : (
        <p className="sheet-lead">受け付けは終わっています。</p>
      )}
      <div className="btn-col">
        {question.answerCount > 0 && (
          <button type="button" className="btn btn-primary btn-block" onClick={onSeeAnswers}>
            答えを「行きたい」で見る
          </button>
        )}
        {s.open && (
          <button type="button" className="btn btn-plain btn-block" disabled={busy} onClick={closeQuestion}>
            締め切る
          </button>
        )}
        <button type="button" className="btn btn-soft btn-block" onClick={close}>
          閉じる
        </button>
      </div>
    </div>
  );
}

function QuestionSheet({ question, onClose, onSeeAnswers }: { question: Question; onClose: () => void; onSeeAnswers: () => void }) {
  return (
    <Sheet label="教えてリンク" onClose={onClose} className="small-sheet">
      <QuestionBody question={question} onSeeAnswers={onSeeAnswers} />
    </Sheet>
  );
}

