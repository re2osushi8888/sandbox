import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { ListLink, OwnerPlace, PlaceList } from "../../shared/types";
import { t } from "../i18n";
import { messageOf, ownerApi } from "../lib/api";
import { copyText } from "../lib/device";
import { isOwnerPlace, isWant } from "../lib/filter";
import { placesIn } from "../lib/lists";
import { closeParams, openParams, setParams, useCloseStale } from "../lib/nav";
import { aiEntriesOptions, listLinksOptions, listShareOptions, ownerKeys, patchData } from "../lib/queries";
import { visibleInListLink } from "../lib/sendFilter";
import { confirmAction, toast } from "../ui/feedback";
import { IconChevron, IconCopy, IconPlus } from "../ui/icons";
import { ErrorState, LinkBox, Skeleton } from "../ui/parts";
import { Sheet, useSheetClose } from "../ui/Sheet";
import { ListInvite } from "./ListInvite";
import { useSession } from "./session";
import { useLists, usePlaces } from "./store";

const BOOK_OWNER = "owner";
const listUrl = (link: ListLink) => `${location.origin}/l/${link.token}`;

/** 確かめてから、リンクを止める。止めたら true。before は、一覧から消す直前に呼ぶ */
function useStopLink() {
  const { me } = useSession();
  const client = useQueryClient();
  return async (list: PlaceList, before?: () => void) => {
    if (!(await confirmAction(t.listShare.stopTitle(list.name), t.listShare.stopBody, t.listShare.stopConfirm, true))) return;
    try {
      await ownerApi.unshareList(list.id);
      before?.();
      await patchData<ListLink[]>(client, ownerKeys.listLinks(me.id), (all) => all.filter((l) => l.listId !== list.id));
      toast(t.listShare.stopped);
    } catch (error) {
      toast(messageOf(error), "error");
    }
  };
}

/** どのリストを送るかを選ぶ */
function Picker({ lists, places }: { lists: PlaceList[]; places: OwnerPlace[] }) {
  return (
    <div className="sheet-body pad">
      <h2 className="sheet-title">{t.listShare.entry}</h2>
      <p className="sheet-lead">{lists.length === 0 ? t.listShare.noLists : t.listShare.pick}</p>
      {lists.length === 0 ? (
        <button type="button" className="btn btn-primary btn-block" onClick={() => setParams({ ls: null, le: "new" })}>
          <IconPlus size={18} />
          {t.listShare.makeList}
        </button>
      ) : (
        <ul className="rows">
          {lists.map((list) => (
            <li key={list.id}>
              <button type="button" className="row" onClick={() => setParams({ ls: list.id })}>
                <span className="row-main row-wrap lshare-name">{list.name}</span>
                <span className="row-count">{t.listShare.seen(visibleInListLink(placesIn(list, places)).length)}</span>
                <IconChevron size={18} className="row-chev" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 開いたらすぐリンクを出す。見える場所が無ければ、理由を書いて出さない */
function Send({ list, places }: { list: PlaceList; places: OwnerPlace[] }) {
  const { me } = useSession();
  const close = useSheetClose();
  const stop = useStopLink();
  // 止めたあとは、押されるまで作り直さない。round は、作り直すたびに進める
  const [stopped, setStopped] = useState(false);
  const [round, setRound] = useState(0);
  // 招待を作れるのは持ち主だけ（サーバーも断る）
  const [invite, setInvite] = useState(false);

  const members = placesIn(list, places);
  // AI は、アプリを開いたままでも場所やリストを足せる。件数を出してリンクを作る前に、取り直す
  const client = useQueryClient();
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    const keys = [ownerKeys.places(me.id), ownerKeys.lists(me.id), ownerKeys.aiEntries(me.id)];
    void Promise.all(keys.map((queryKey) => client.refetchQueries({ queryKey, exact: true }))).finally(() => setFresh(true));
  }, [client, me.id]);
  const entries = useQuery(aiEntriesOptions(me.id)).data;
  const inList = (e: { listId: string }) => e.listId === list.id;
  const shown = visibleInListLink(members);
  const visible = shown.length;
  const wants = shown.filter(isWant).length;
  const privates = members.length - visible;
  const byAi = shown.filter((p) => (isOwnerPlace(p) && p.ai) || entries?.added.some((e) => inList(e) && e.placeId === p.id));
  const pending = entries?.waiting.filter(inList).length ?? 0;

  const links = useQuery(listLinksOptions(me.id));
  const link = links.data?.find((l) => l.listId === list.id);
  const make = useQuery({ ...listShareOptions(me.id, list.id, round), enabled: fresh && visible > 0 && links.data !== undefined && !link && !stopped });
  const error = link ? null : (links.data === undefined ? links.error : make.error);

  return (
    <div className="sheet-body pad">
      <h2 className="sheet-title sheet-title-q">{t.listShare.title(list.name)}</h2>
      <p className="sheet-lead">{t.listShare.lead}</p>

      <div className="lshare-count" role={visible === 0 ? "alert" : undefined}>
        <p className="lshare-seen">{members.length === 0 ? t.listShare.empty : visible === 0 ? t.listShare.none : t.listShare.willSee(visible - wants, wants)}</p>
        {privates > 0 && <p>{t.listShare.hiddenPrivate(privates)}</p>}
        {privates > 0 && <p>{t.listShare.howToShow}</p>}
        {byAi.length > 0 && <p>{t.ai.sendAdded(byAi.length, byAi.map((p) => p.name).join(t.separator))}</p>}
        {pending > 0 && <p>{t.ai.sendWaiting(pending)}</p>}
      </div>

      {members.length === 0 && (
        <button type="button" className="btn btn-primary btn-block" onClick={() => setParams({ ls: null, le: list.id })}>
          {t.listPage.addPlaces}
        </button>
      )}

      {stopped ? (
        <>
          <p className="sheet-lead">{t.listShare.stoppedLead}</p>
          {visible > 0 && (
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => {
                setRound((n) => n + 1);
                setStopped(false);
              }}
            >
              {t.listShare.again}
            </button>
          )}
        </>
      ) : link && visible > 0 ? (
        <>
          {me.id === BOOK_OWNER && (
            <div className="linvite">
              <label>
                <input type="checkbox" checked={invite} onChange={(e) => setInvite(e.target.checked)} aria-describedby="list-invite-hint" />
                {t.listInvite.option}
              </label>
              <p id="list-invite-hint">{t.listInvite.hint}</p>
            </div>
          )}
          {invite ? (
            <ListInvite list={list} url={listUrl(link)} title={t.listShare.message(list.name, me.name)} />
          ) : (
            <LinkBox url={listUrl(link)} shareTitle={t.listShare.message(list.name, me.name)} shareText={t.listShare.message(list.name, me.name)} />
          )}
        </>
      ) : link ? (
        <p className="sheet-lead">{t.listShare.showsNothing}</p>
      ) : visible > 0 ? (
        error ? (
          <ErrorState error={error} onRetry={() => void (links.data === undefined ? links.refetch() : make.refetch())} />
        ) : (
          <Skeleton className="sk-row" />
        )
      ) : null}

      <div className="btn-col">
        {link && !stopped && (
          <button type="button" className="btn btn-plain btn-block btn-stack" onClick={() => void stop(list, () => setStopped(true))}>
            {t.listShare.stop}
            <span className="btn-hint">{t.listShare.stopHint}</span>
          </button>
        )}
        <button type="button" className="btn btn-soft btn-block" onClick={close}>
          {t.close}
        </button>
      </div>
    </div>
  );
}

/** URL の ls。"pick" はリストを選ぶところから */
export function ShareList({ id }: { id: string }) {
  const lists = useLists().data;
  const places = usePlaces().data;
  const list = lists?.find((l) => l.id === id);
  useCloseStale(lists !== undefined && id !== "pick" && !list, { ls: null });
  if (!lists || !places || (id !== "pick" && !list)) return null;
  return (
    <Sheet label={list ? t.listShare.title(list.name) : t.listShare.entry} onClose={() => closeParams({ ls: null })} className="small-sheet">
      {list ? <Send key={list.id} list={list} places={places} /> : <Picker lists={lists} places={places} />}
    </Sheet>
  );
}

/** 「自分のおすすめを見せる」の中の、いまリンクを出しているリスト */
export function SharedLists() {
  const { me } = useSession();
  const lists = useLists().data;
  const links = useQuery(listLinksOptions(me.id));
  const stop = useStopLink();
  const shared = (links.data ?? []).flatMap((link) => {
    const list = lists?.find((l) => l.id === link.listId);
    return list ? [{ link, list }] : [];
  });

  return (
    <section className="section" aria-labelledby="sec-lists">
      <h2 id="sec-lists" className="section-title">
        {t.listShare.sharedTitle}
      </h2>
      <p className="section-lead">{t.listShare.lead}</p>
      {links.data === undefined && links.error ? (
        <ErrorState error={links.error} onRetry={() => void links.refetch()} />
      ) : links.data !== undefined && shared.length === 0 ? (
        <button type="button" className="btn btn-soft btn-block" onClick={() => openParams({ ls: "pick" })}>
          {t.listShare.entry}
        </button>
      ) : (
        <ul className="rows">
          {shared.map(({ link, list }) => (
            <li key={list.id}>
              <div className="row row-split">
                <button type="button" className="row-hit" onClick={() => openParams({ ls: list.id })}>
                  <span className="row-main row-wrap">{list.name}</span>
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t.listShare.copyFor(list.name)}
                  onClick={async () => {
                    if (await copyText(listUrl(link))) toast(t.link.copiedToast);
                    else openParams({ ls: list.id });
                  }}
                >
                  <IconCopy size={20} />
                </button>
                <button type="button" className="text-btn lshare-stop" aria-label={t.listShare.stopFor(list.name)} onClick={() => void stop(list)}>
                  {t.listShare.stopShort}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
