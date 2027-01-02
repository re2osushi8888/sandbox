import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { areaCandidates } from "../../shared/region";
import type { NewPlace, OwnerPlace, PlaceCandidate, PlacePatch } from "../../shared/types";
import { t } from "../i18n";
import { messageOf, ownerApi } from "../lib/api";
import { store } from "../lib/device";
import { currentMonth } from "../lib/format";
import { cacheEpoch } from "../lib/persist";
import { ownerKeys, photoUsageOptions } from "../lib/queries";
import { closeParams, openParams, releaseLeaveGuard, setParams, useLeaveGuard } from "../lib/nav";
import { choose, confirmAction, toast, type ToastAction } from "../ui/feedback";
import { IconBack, IconCamera, IconClose, IconPin, IconTrash } from "../ui/icons";
import { PlaceSearch } from "../ui/PlaceSearch";
import { Segmented, Spinner, TagChip } from "../ui/parts";
import { Sheet, useEscape, useSheetClose } from "../ui/Sheet";
import { clearUnfinished, type Draft, draftKey, initialDraft, listUnfinished, loadDraft, markUnfinished, NO_SPOT } from "./drafts";
import { adoptedPatch, buildPatch, type FlowMode, type FormState, loadedForm, sameValue } from "./formModel";
import { matchAreas } from "./areas";
import { PinStep } from "./PinStep";
import { knownPeople, matchPeople } from "./people";
import { usePhotoQueue } from "./photos";
import { useSession } from "./session";
import { useFriends, useOwnerActions, usePlaces } from "./store";

// 追加・編集・「行った！」の画面。同じフォームを3つの入口で使う

export type { FlowMode } from "./formModel";

export function PlaceFlow({ mode }: { mode: FlowMode }) {
  return (
    <Sheet variant="full" label={mode.kind === "new" ? t.form.newTitle : mode.kind === "went" ? t.wentNow : t.form.editTitle} onClose={() => closeParams({ f: null })} swipeToClose={false} className="flow-sheet">
      <FlowBody mode={mode} />
    </Sheet>
  );
}

function FlowBody({ mode }: { mode: FlowMode }) {
  const close = useSheetClose();
  const [initial] = useState(() => loadDraft(mode));
  const [draft, setDraft] = useState<Draft>(initial.draft);
  const [restored, setRestored] = useState(initial.restored);
  const photos = usePhotoQueue();
  const places = usePlaces().data;

  // 場所は作れたが写真が送れていない入力。「＋」は新しい場所から始め、続きは聞いてから開く
  const [unfinished, setUnfinished] = useState(() => (mode.kind === "new" ? listUnfinished() : []));
  const offers = places ? unfinished.filter((u) => places.some((p) => p.id === u.placeId)) : [];
  useEffect(() => {
    if (!places) return;
    for (const u of unfinished) if (!places.some((p) => p.id === u.placeId)) clearUnfinished(u.placeId);
  }, [places, unfinished]);

  const meaningful =
    !sameValue(draft.form, draft.started) ||
    photos.items.length > 0 || (mode.kind === "new" && (draft.query.trim() !== "" || !sameValue(draft.spot, NO_SPOT)));
  const key = draftKey(mode, draft.placeId);
  // 閉じ始めたら、もう下書きを書かない（閉じる途中に保存の遅れが走って、消した下書きが戻るのを防ぐ）
  const closing = useRef(false);

  // 入力のたびに下書きを残す（リロードしても消えない）
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (meaningful && !closing.current) store.set(key, draft);
    }, 250);
    return () => clearTimeout(id);
  }, [draft, meaningful, key]);

  const update = useCallback((patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch })), []);
  const setForm = useCallback((patch: Partial<FormState>) => setDraft((d) => ({ ...d, form: { ...d.form, ...patch } })), []);

  // 閉じる。入力中は戻るの見張りがあるので、先に外してから閉じる（外さないと、閉じる 1 回の戻るが見張りに当たる）
  const closeFlow = () => {
    closing.current = true;
    releaseLeaveGuard();
    close();
  };

  const asking = useRef(false);
  const leave = async () => {
    if (asking.current) return;
    if (!meaningful) {
      store.remove(key);
      return closeFlow();
    }
    const pendingPhotos = photos.items.some((i) => i.status !== "done");
    const saved = draft.placeId ? t.form.savedStays : t.form.draftStays;
    const message = pendingPhotos ? saved + t.form.photosLost : saved;
    asking.current = true;
    const answer = await choose(t.form.leaveTitle, message, [
      { label: t.form.keepDraft, value: "keep", tone: "primary" },
      { label: t.form.discard, value: "discard", tone: "danger" },
      { label: t.form.stay, value: "stay", tone: "plain" },
    ]);
    asking.current = false;
    if (answer === null || answer === "stay") return;
    if (answer === "discard") {
      store.remove(key);
      if (draft.placeId) clearUnfinished(draft.placeId);
    } else store.set(key, draft);
    closeFlow();
  };

  // 入力のある間は、戻る・スワイプで戻る・Esc を、先に聞く（写真が消える）
  useLeaveGuard(meaningful, () => void leave());
  useEscape(() => void leave());

  // 保存の途中（await のあと）に呼ばれるので、描画時の draft は古い。作れた場所の id は ref で持つ
  const createdId = useRef<string | null>(null);
  const finish = (message: string, action?: ToastAction) => {
    const id = createdId.current ?? draft.placeId;
    store.remove(draftKey(mode, id));
    if (id) clearUnfinished(id);
    toast(message, "ok", action);
    closeFlow();
  };

  // 新しい場所ができたら、下書きはその場所のものになる（次の「＋」に持ち越さない）
  const created = (place: OwnerPlace) => {
    createdId.current = place.id;
    store.remove(draftKey(mode));
    update({ placeId: place.id, loaded: loadedForm(place) });
    if (photos.items.some((i) => i.status !== "done")) markUnfinished({ placeId: place.id, name: place.name, at: new Date().toISOString() });
  };

  /** 場所を選んだときに入れておくエリア。自分で使っている呼び名にそろえる */
  const areaFor = (spot: { lat: number; lon: number; address: string | null; area: string | null }) => areaCandidates(spot, places ?? [])[0] ?? "";

  const title = mode.kind === "new" ? (draft.step === "form" ? t.form.newTitle : t.form.findTitle) : mode.kind === "went" ? t.wentNow : t.form.editTitle;
  const canBack = mode.kind === "new" && draft.step !== "find" && !draft.placeId;
  const waitingForOffers = mode.kind === "new" && unfinished.length > 0 && !places;
  const offer = offers[0];

  const [epoch, setEpoch] = useState(0); // 入力欄の中身（検索語など）も最初に戻すため、手順の部品を作り直す
  const discardAll = () => {
    store.remove(key);
    setDraft(initialDraft(mode));
    setRestored(false);
    setEpoch((n) => n + 1);
  };

  return (
    <div className="flow" data-step={draft.step}>
      <header className="flow-head">
        {canBack && !offer ? (
          <button type="button" className="icon-btn" aria-label={t.form.backToFind} onClick={() => update({ step: "find" })}>
            <IconBack />
          </button>
        ) : (
          <span className="icon-btn-spacer" />
        )}
        <h2 className="flow-title">{title}</h2>
        <button type="button" className="icon-btn" aria-label={t.close} onClick={() => void leave()}>
          <IconClose />
        </button>
      </header>

      {waitingForOffers ? (
        <div className="flow-body">
          <Spinner label={t.form.loading} />
        </div>
      ) : offer ? (
        <div className="flow-body">
          <div className="offer" role="group" aria-label={t.form.unfinished}>
            <h3 className="offer-title">{t.form.unfinishedTitle(offer.name)}</h3>
            <p className="offer-text">{t.form.unfinishedBody}</p>
            <div className="btn-col">
              <button type="button" className="btn btn-primary btn-block btn-lg" onClick={() => setParams({ f: `e:${offer.placeId}` })}>
                {t.form.resume(offer.name)}
              </button>
              <button
                type="button"
                className="btn btn-danger-quiet btn-block"
                onClick={async () => {
                  if (!(await confirmAction(t.form.dropTitle(offer.name), t.form.dropBody, t.form.dropConfirm, true))) return;
                  clearUnfinished(offer.placeId);
                  setUnfinished((list) => list.filter((u) => u.placeId !== offer.placeId));
                }}
              >
                {t.form.drop}
              </button>
              <button type="button" className="btn btn-plain btn-block" onClick={() => setUnfinished([])}>
                {t.form.addNew}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {restored && (
            <div className="banner" role="status">
              <span>
                {t.form.restored}
                {initial.conflicts.length > 0 && t.form.conflicts(initial.conflicts)}
              </span>
              <button type="button" className="link-btn" onClick={discardAll}>
                {t.form.startOver}
              </button>
            </div>
          )}
          {draft.step === "find" && (
            <div className="flow-body" key={epoch}>
              <FindStep
                query={draft.query}
                onQuery={(query) => update({ query })}
                onPick={(c: PlaceCandidate) =>
                  update({
                    // おおよその位置しか分からないリンクは、地図で合わせてもらう
                    step: c.approximate ? "pin" : "form",
                    spot: { lat: c.lat, lon: c.lon, address: c.address, googleUrl: c.googleUrl },
                    form: { ...draft.form, name: c.name, area: areaFor(c) },
                  })
                }
                onPin={() => update({ step: "pin" })}
                onSkip={() => update({ step: "form", spot: NO_SPOT })}
              />
            </div>
          )}
          {draft.step === "pin" && (
            <PinStep
              initial={
                // 「探す」から、おおよその位置のまま来たとき（リンクが付いているのは、そのときだけ）
                draft.spot.lat !== null && draft.spot.lon !== null && draft.spot.googleUrl ? { ...draft.spot, lat: draft.spot.lat, lon: draft.spot.lon, name: draft.form.name, area: draft.form.area || null, approximate: true } : null
              }
              center={draft.spot.lat !== null && draft.spot.lon !== null ? [draft.spot.lon, draft.spot.lat] : lastCenter(places)}
              zoom={draft.spot.lat !== null ? 16 : 13}
              onDone={(spot, found) =>
                update({
                  step: "form",
                  // 検索で選んだ場所なら、名前・エリア・住所も入れる。位置は、合わせたピンのほうを使う
                  spot: { ...spot, googleUrl: found?.googleUrl ?? null },
                  form: { ...draft.form, name: found?.name ?? draft.form.name, area: areaFor({ ...spot, area: found?.area ?? null }) },
                })
              }
              onSkip={() => update({ step: "form", spot: NO_SPOT })}
            />
          )}
          {draft.step === "form" && (
            <FormStep key={epoch} mode={mode} draft={draft} photos={photos} setForm={setForm} update={update} onCreated={created} onFinish={finish} onPickAgain={() => update({ step: "find" })} />
          )}
        </>
      )}
    </div>
  );
}

function lastCenter(places: OwnerPlace[] | undefined): [number, number] | null {
  const p = places?.find((x) => x.lat !== null && x.lon !== null);
  return p ? [p.lon!, p.lat!] : null;
}

function FindStep({ query, onQuery, onPick, onPin, onSkip }: { query: string; onQuery: (q: string) => void; onPick: (c: PlaceCandidate) => void; onPin: () => void; onSkip: () => void }) {
  return (
    <PlaceSearch search={ownerApi.search} onPick={onPick} initialQuery={query} onQueryChange={onQuery}>
      <ul className="rows rows-actions">
        <li>
          <button type="button" className="row" onClick={onPin}>
            <span className="row-icon">
              <IconPin size={20} />
            </span>
            <span className="row-col">
              <span className="row-main">{t.form.placePin}</span>
              <span className="row-sub">{t.form.placePinHint}</span>
            </span>
          </button>
        </li>
        <li>
          <button type="button" className="row" onClick={onSkip}>
            <span className="row-icon">
              <IconCamera size={20} />
            </span>
            <span className="row-col">
              <span className="row-main">{t.form.skip}</span>
              <span className="row-sub">{t.form.skipHint}</span>
            </span>
          </button>
        </li>
      </ul>
    </PlaceSearch>
  );
}

interface FormStepProps {
  mode: FlowMode;
  draft: Draft;
  photos: ReturnType<typeof usePhotoQueue>;
  setForm: (patch: Partial<FormState>) => void;
  update: (patch: Partial<Draft>) => void;
  onCreated: (place: OwnerPlace) => void;
  onFinish: (message: string, action?: ToastAction) => void;
  onPickAgain: () => void;
}

const MAX_PHOTOS = 10;
/** 一度に出す候補の数。残りは、名前を打つと出てくる */
const MAX_PEOPLE = 8;
type Phase = "text" | "prepare" | "upload" | "publish";

function FormStep({ mode, draft, photos, setForm, update, onCreated, onFinish, onPickAgain }: FormStepProps) {
  const actions = useOwnerActions();
  const places = usePlaces().data;
  const friends = useFriends().data;
  const { form, spot } = draft;
  const existing = mode.kind === "new" ? null : mode.place;
  const [existingPhotos, setExistingPhotos] = useState<string[]>(existing?.photoIds ?? []);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [photoTotal, setPhotoTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  // サーバーにある場所。作れていれば、保存し直しても同じ場所を使う（新しく作り直さない）
  const [serverPlace, setServerPlace] = useState<OwnerPlace | null>(() => existing ?? (draft.placeId ? (places?.find((p) => p.id === draft.placeId) ?? null) : null));
  const server = useRef(serverPlace);
  const setServer = (place: OwnerPlace) => {
    server.current = place;
    setServerPlace(place);
  };
  const reminded = useRef(false);
  const attempt = useRef<{ name: string; since: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const went = form.status === "went";
  const { me } = useSession();
  const queryClient = useQueryClient();
  const usage = useQuery(photoUsageOptions(me.id)).data;
  const recount = () => void queryClient.invalidateQueries({ queryKey: ownerKeys.photoUsage(me.id) });
  const sent = photos.items.filter((i) => i.status === "done").length;
  // 送り終えた分は数え直しで残りから引かれるので、ここで引くのは、まだ送っていない分だけ
  const left = usage ? Math.max(0, usage.left - (photos.items.length - sent)) : Infinity;
  const placeSlots = MAX_PHOTOS - existingPhotos.length - photos.items.length;
  const slots = usage?.storageFull ? 0 : Math.min(placeSlots, left);
  const limitNote = usage?.storageFull ? t.form.photoStorageFull : left === 0 ? t.form.photosUsedUp : usage?.warn ? t.form.photosLeft(left) : null;
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: ownerKeys.photoUsage(me.id) });
  }, [queryClient, me.id, sent]);
  // 公開するつもりなのに、まだ友達に見えない（写真が送れていない、など）
  const stillPrivate = serverPlace !== null && went && form.visibility === "friends" && serverPlace.visibility !== "friends";

  // 開いたときの1回だけ
  const focusName = useEffectEvent(() => {
    if (mode.kind === "new" && !form.name) nameInput.current?.focus({ preventScroll: true });
  });
  useEffect(() => {
    focusName();
  }, []);

  const everyone = useMemo(() => knownPeople(places ?? [], friends ?? []), [places, friends]);
  const people = matchPeople(everyone, form.sourceName);

  const areas = useMemo(() => matchAreas(areaCandidates({ ...spot, area: null }, places ?? []), places ?? [], form.area), [spot, places, form.area]);

  const used = useMemo(() => {
    const count = (kind: "genre" | "scene") => {
      const m = new Map<string, number>();
      for (const p of places ?? []) for (const t of p.tags[kind]) m.set(t, (m.get(t) ?? 0) + 1);
      return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
    };
    return { genre: count("genre"), scene: count("scene") };
  }, [places]);

  const pickFiles = (list: FileList | null) => {
    if (!list) return;
    const files = [...list].slice(0, Math.max(0, slots));
    if (list.length > files.length) toast(files.length === left ? t.form.photosUsedUp : t.form.tooManyPhotos(MAX_PHOTOS), "error");
    photos.add(files);
    if (fileInput.current) fileInput.current.value = "";
  };

  /** 新しい場所を作るときの入力（文字の項目はすべて） */
  const newPlaceInput = (): NewPlace => ({
    status: form.status,
    name: form.name.trim(),
    tags: { genre: form.genre, scene: form.scene },
    ...(form.status === "went" ? { note: form.note.trim(), visitedMonth: form.visitedMonth || null } : { reason: form.reason.trim(), sourceName: form.sourceName.trim() || null }),
    lat: spot.lat,
    lon: spot.lon,
    area: form.area.trim() || null,
    address: spot.address,
    googleUrl: spot.googleUrl,
  });

  /** 前に通信が切れて、作れたかどうか分からない場合は、重複して作らず、できていればそれを使う */
  const adoptIfCreated = async (): Promise<OwnerPlace | null> => {
    if (!attempt.current) return null;
    const { name, since } = attempt.current;
    const list = await ownerApi.places();
    return list.find((p) => p.name === name && p.createdAt >= since) ?? null;
  };

  /** 入れたリストの名前。消されていれば null */
  const addToList = async (placeId: string, listId: string): Promise<string | null> => {
    const all = await ownerApi.lists();
    const target = all.find((l) => l.id === listId);
    if (!target) return null;
    const saved = await ownerApi.setPlaceLists(
      placeId,
      all.filter((l) => l.id === listId || l.placeIds.includes(placeId)).map((l) => l.id),
    );
    await actions.changeLists(() => saved);
    return target.name;
  };

  const save = async () => {
    if (busyRef.current) return;
    if (!form.name.trim()) {
      setError(t.form.nameRequired);
      nameInput.current?.focus();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setPhase("text");
    setError(null);
    const epoch = cacheEpoch();
    try {
      const current = server.current;
      const publishing = form.status === "went" && form.visibility === "friends" && current?.visibility !== "friends";
      if (publishing && !reminded.current) {
        const answer = await choose(t.form.publishTitle, t.form.publishBody, [
          { label: t.form.publish, value: "ok", tone: "primary" },
          { label: t.form.review, value: "no", tone: "plain" },
        ]);
        if (answer !== "ok") return;
        reminded.current = true;
      }
      if (current?.status === "went" && current.visibility === "friends" && form.status === "want") {
        if (!(await confirmAction(t.form.backToWantTitle, t.form.backToWantBody, t.form.backToWant))) return;
      }

      // 1. 場所（文字）を先に保存する。写真が失敗しても、文字は残る
      let place = current;
      if (!place) {
        const found = await adoptIfCreated().catch(() => null);
        if (found) place = found;
        else {
          const input = newPlaceInput();
          attempt.current = { name: input.name, since: new Date(Date.now() - 2000).toISOString() };
          place = await ownerApi.createPlace(input);
        }
        attempt.current = null;
        // 返事を待つ間にログアウトや別の人のログインがあれば、下書きや「続き」の印を書かない
        if (epoch !== cacheEpoch()) return;
        setServer(place);
        onCreated(place);
        const patch = found ? adoptedPatch(found, form, spot) : {};
        if (Object.keys(patch).length > 0) {
          place = await ownerApi.patchPlace(place.id, patch);
          setServer(place);
          update({ loaded: loadedForm(place) });
        }
      } else {
        // 読み込んだ値から変えた項目だけ送る。触っていない項目は、ほかで変わっていても戻さない
        const patch: PlacePatch = buildPatch(draft.loaded ?? loadedForm(place), form);
        if (Object.keys(patch).length > 0) {
          place = await ownerApi.patchPlace(place.id, patch);
          setServer(place);
          update({ loaded: loadedForm(place) });
        }
      }
      await actions.upsertPlace(place);
      // リストを開いたまま ＋ を押したときは、そのリストに入れる
      const into = mode.kind === "new" && mode.listId ? await addToList(place.id, mode.listId) : null;

      // 2. 写真。縮小が終わるまで待ち、すべて送る。失敗した写真は 1 枚ずつ再送できる
      const toSend = photos.items.filter((i) => i.status !== "done").length;
      let allSent = true;
      if (toSend > 0) {
        setPhotoTotal(toSend);
        setPhase("prepare");
        await photos.settled();
        setPhase("upload");
        allSent = await photos.uploadAll(place.id);
      }

      // 3. 公開の切り替えは、写真がすべて送れてから（新しい場所と「行った！」はいつも自分だけから始まる）
      setPhase("publish");
      if (place.status === "went" && place.visibility !== form.visibility && (form.visibility === "private" || allSent)) {
        place = await ownerApi.patchPlace(place.id, { visibility: form.visibility });
        setServer(place);
        await actions.upsertPlace(place);
      }
      // 写真の枚数を一覧に反映する
      if (toSend > 0) {
        const fresh = (await ownerApi.places().catch(() => null))?.find((p) => p.id === place!.id);
        if (fresh) await actions.upsertPlace(fresh);
      }

      if (!allSent) return; // 送れなかった写真の案内は、下に出る（各写真の「再送」）
      const published = place.visibility === "friends";
      const message = into ? (published ? t.form.publishedInto : t.form.savedInto)(into) : form.status === "want" ? t.form.savedWant : published ? t.form.published : t.saved;
      // 追加のあとだけ、リストに入れる入口を出す（無視できる）。リストの編集から来たときは、編集の画面で入る
      const id = place.id;
      onFinish(message, mode.kind === "new" && !mode.pick ? { label: t.addToList, run: () => openParams({ la: id }) } : undefined);
    } catch (e) {
      // 通信が切れたときは、作れたかどうか分からない。次の保存でサーバーを確かめてから作る
      const notPublished = server.current !== null && form.status === "went" && form.visibility === "friends" && server.current.visibility !== "friends";
      setError(`${messageOf(e)}${notPublished ? t.form.notPublished : ""}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
      setPhase(null);
    }
  };

  const remove = async () => {
    if (!existing) return;
    if (!(await confirmAction(t.form.deleteTitle(existing.name), t.form.deleteBody, t.form.deleteConfirm, true))) return;
    setBusy(true);
    try {
      await ownerApi.deletePlace(existing.id);
      await actions.removePlace(existing.id);
      onFinish(t.form.deleted);
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };

  const removeExisting = async (id: string) => {
    if (!(await confirmAction(t.form.deletePhotoTitle, t.cannotUndo, t.form.deleteConfirm, true))) return;
    try {
      await ownerApi.deletePhoto(id);
      setExistingPhotos((l) => l.filter((x) => x !== id));
      recount();
      if (server.current) {
        const next = { ...server.current, photoIds: server.current.photoIds.filter((x) => x !== id) };
        setServer(next);
        await actions.upsertPlace(next);
      }
    } catch (e) {
      toast(messageOf(e), "error");
    }
  };

  /** 失敗した 1 枚だけをやり直す。場所がまだ無ければ、縮小からやり直す */
  const retryPhoto = async (key: string) => {
    const place = server.current;
    if (!place) return photos.reprocess(key);
    if (!(await photos.uploadOne(place.id, key))) return;
    const fresh = (await ownerApi.places().catch(() => null))?.find((p) => p.id === place.id);
    if (fresh) await actions.upsertPlace(fresh);
  };

  const failedPhotos = photos.items.filter((i) => i.status === "error");
  const failed = failedPhotos.length > 0;
  const working = photos.items.filter((i) => i.status === "processing").length;
  const unsent = photos.items.filter((i) => i.status === "ready" || i.status === "uploading").length;
  const progress =
    phase === "prepare"
      ? t.form.preparing(Math.max(0, photoTotal - working), photoTotal)
      : phase === "upload"
        ? t.form.uploading(Math.max(0, photoTotal - unsent), photoTotal)
        : phase === "publish"
          ? t.form.publishing
          : t.form.saving;
  const saveLabel = busy ? progress : failed || (draft.placeId && mode.kind === "new") ? t.form.saveRest : mode.kind === "went" ? t.form.saveWent : mode.kind === "edit" ? t.saveChanges : t.form.save;

  return (
    <>
      <div className="flow-body flow-form">
        <section className="spot">
          <span className="spot-pin" aria-hidden="true">
            <IconPin size={20} />
          </span>
          <div className="spot-main">
            <label className="field-label" htmlFor="f-name">
              {t.form.name}
            </label>
            <input id="f-name" ref={nameInput} className="input" value={form.name} onChange={(e) => setForm({ name: e.target.value })} maxLength={100} placeholder={t.form.namePlaceholder} autoComplete="off" enterKeyHint="next" />
            <p className="spot-sub">
              {spot.lat === null ? t.form.noSpot : spot.address || t.form.pinned}
              {mode.kind === "new" && !draft.placeId && (
                <button type="button" className="link-btn" onClick={onPickAgain}>
                  {t.form.pickAgain}
                </button>
              )}
            </p>
          </div>
        </section>

        <section className="field">
          <label className="field-label" htmlFor="f-area">
            {t.form.area}
          </label>
          <input id="f-area" className="input" value={form.area} onChange={(e) => setForm({ area: e.target.value })} maxLength={100} placeholder={t.form.areaPlaceholder} autoComplete="off" />
          {areas.length > 0 && (
            <div className="chips chips-wrap field-chips" role="group" aria-label={t.form.areaChoices}>
              {areas.map((name) => (
                <TagChip key={name} name={name} selected={name === form.area.trim()} onClick={() => setForm({ area: name === form.area.trim() ? "" : name })} />
              ))}
            </div>
          )}
        </section>

        <section className="field">
          <div className="status-toggle" role="radiogroup" aria-label={t.form.status}>
            <button type="button" role="radio" aria-checked={went} data-on={went} onClick={() => setForm({ status: "went" })}>
              {t.went}
            </button>
            <button type="button" role="radio" aria-checked={!went} data-on={!went} onClick={() => setForm({ status: "want" })}>
              {t.want}
            </button>
          </div>
        </section>

        <section className="field">
          <h3 className="field-label">{t.form.photos} {existingPhotos.length + photos.items.length > 0 && <span className="muted">{existingPhotos.length + photos.items.length}/{MAX_PHOTOS}</span>}</h3>
          <div className="ptiles">
            {existingPhotos.map((id) => (
              <div key={id} className="ptile">
                <img src={ownerApi.photoUrl(id, "small")} alt="" loading="lazy" decoding="async" />
                <button type="button" className="ptile-x" aria-label={t.form.deletePhoto} onClick={() => removeExisting(id)}>
                  <IconClose size={14} />
                </button>
              </div>
            ))}
            {photos.items.map((it) => (
              <div key={it.key} className="ptile" data-status={it.status}>
                {it.thumbUrl ? <img src={it.thumbUrl} alt="" /> : <span className="ptile-wait" />}
                {it.status === "processing" && (
                  <span className="ptile-over">
                    <Spinner label={t.form.photoPreparing} />
                  </span>
                )}
                {it.status === "uploading" && (
                  <span className="ptile-over" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(it.progress * 100)} aria-label={t.form.photoUploading}>
                    <span className="ptile-bar">
                      <i style={{ width: `${Math.max(8, it.progress * 100)}%` }} />
                    </span>
                  </span>
                )}
                {it.status === "done" && <span className="ptile-done">{t.form.photoSent}</span>}
                {it.status === "error" && (
                  <button type="button" className="ptile-over ptile-retry" onClick={() => void retryPhoto(it.key)} disabled={busy} aria-label={t.form.retryLabel(it.message ?? t.form.photoFailed)}>
                    <b>{t.form.retry}</b>
                    <small>{it.stage === "process" ? t.form.unreadable : t.form.unsendable}</small>
                  </button>
                )}
                {it.status !== "done" && it.status !== "uploading" && (
                  <button type="button" className="ptile-x" aria-label={t.form.dropPhoto} onClick={() => photos.remove(it.key)}>
                    <IconClose size={14} />
                  </button>
                )}
              </div>
            ))}
            {slots > 0 && (
              <button type="button" className="ptile ptile-add" onClick={() => fileInput.current?.click()} disabled={busy}>
                <IconCamera size={26} />
                <span>{t.form.addPhoto}</span>
              </button>
            )}
          </div>
          <input ref={fileInput} className="visually-hidden" type="file" accept="image/*" multiple onChange={(e) => pickFiles(e.target.files)} tabIndex={-1} aria-hidden="true" data-testid="photo-input" />
          {limitNote && (
            <p className="hint photo-limit" role="status">
              {limitNote}
            </p>
          )}
          <p className="hint">{t.form.photoHint}</p>
        </section>

        {went ? (
          <section className="field">
            <label className="field-label" htmlFor="f-note">
              {t.form.note}
            </label>
            {mode.kind === "went" && (mode.place.reason || mode.place.sourceName) && (
              <div className="reason reason-ref">
                <p className="reason-by">{mode.place.sourceName ? t.form.fromForReference(mode.place.sourceName) : t.form.reasonForReference}</p>
                {mode.place.reason && <p className="reason-text">{mode.place.reason}</p>}
              </div>
            )}
            <textarea id="f-note" className="input textarea" rows={3} value={form.note} onChange={(e) => setForm({ note: e.target.value })} maxLength={2000} placeholder={t.form.notePlaceholder} />
          </section>
        ) : (
          <section className="field">
            <label className="field-label" htmlFor="f-reason">
              {t.form.reason}
            </label>
            <textarea id="f-reason" className="input textarea" rows={3} value={form.reason} onChange={(e) => setForm({ reason: e.target.value })} maxLength={2000} placeholder={t.form.reasonPlaceholder} />
            <label className="field-label field-gap" htmlFor="f-source">
              {t.form.source}
            </label>
            <input id="f-source" className="input" value={form.sourceName} onChange={(e) => setForm({ sourceName: e.target.value })} maxLength={100} placeholder={t.form.sourcePlaceholder} autoComplete="off" />
            <div className="chips chips-wrap field-chips" role="group" aria-label={t.form.sourceChoices}>
              {people.slice(0, MAX_PEOPLE).map((name) => (
                <TagChip key={name} name={name} selected={name === form.sourceName.trim()} onClick={() => setForm({ sourceName: name === form.sourceName.trim() ? "" : name })} />
              ))}
            </div>
          </section>
        )}

        <section className="field">
          <h3 className="field-label">{t.form.genre}</h3>
          <TagPicker kind="genre" selected={form.genre} suggestions={t.genreSuggestions} used={used.genre} onChange={(genre) => setForm({ genre })} />
          <h3 className="field-label field-gap">{t.form.scene}</h3>
          <TagPicker kind="scene" selected={form.scene} suggestions={t.sceneSuggestions} used={used.scene} onChange={(scene) => setForm({ scene })} />
        </section>

        {went && (
          <>
            <section className="field">
              <label className="field-label" htmlFor="f-month">
                {t.form.month}
              </label>
              <input id="f-month" className="input input-month" type="month" value={form.visitedMonth} max={currentMonth()} onChange={(e) => setForm({ visitedMonth: e.target.value })} />
            </section>
            <section className="field">
              <h3 className="field-label">{t.form.visibility}</h3>
              <Segmented
                label={t.form.visibilityLabel}
                className="segmented-wide"
                value={form.visibility}
                onChange={(visibility) => setForm({ visibility })}
                options={[
                  { value: "private", label: t.onlyMe },
                  { value: "friends", label: t.allFriends },
                ]}
              />
              <p className="hint">{form.visibility === "friends" ? t.form.friendsHint : t.form.privateHint}</p>
            </section>
          </>
        )}

        {!went && <p className="hint">{t.form.wantHint}</p>}

        {existing && (
          <button type="button" className="btn btn-danger-quiet btn-block" onClick={remove} disabled={busy}>
            <IconTrash size={18} />
            {t.form.delete}
          </button>
        )}
      </div>

      <footer className="flow-foot">
        {failed && !busy && (
          <p className="inline-error" role="alert">
            {t.form.unsent(failedPhotos.length, failedPhotos[0]?.message, stillPrivate)}
          </p>
        )}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="btn btn-primary btn-block btn-lg" onClick={save} disabled={busy || !form.name.trim()}>
          {busy && <Spinner />}
          {saveLabel}
        </button>
      </footer>
    </>
  );
}

const COLLAPSED = 10;

function TagPicker({ kind, selected, suggestions, used, onChange }: { kind: "genre" | "scene"; selected: string[]; suggestions: string[]; used: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  const everything = useMemo(() => [...new Set([...suggestions, ...used, ...selected])], [suggestions, used, selected]);
  // たたんでいる間も、選んだタグは必ず見えるようにする
  const shown = all ? everything : everything.filter((t, i) => i < COLLAPSED || selected.includes(t));
  const full = selected.length >= 10;
  const toggle = (t: string) => onChange(selected.includes(t) ? selected.filter((x) => x !== t) : full ? selected : [...selected, t]);
  const add = () => {
    const t = text.trim().slice(0, 20);
    if (!t) return;
    if (!selected.includes(t) && !full) onChange([...selected, t]);
    setText("");
  };
  return (
    <div className="tagpicker">
      <div className="chips chips-wrap">
        {shown.map((t) => (
          <TagChip key={t} name={t} selected={selected.includes(t)} onClick={() => toggle(t)} />
        ))}
        {everything.length > shown.length && (
          <button type="button" className="chip chip-more" onClick={() => setAll(true)}>
            <span className="chip-body">{t.form.moreTags(everything.length - shown.length)}</span>
          </button>
        )}
      </div>
      <div className="inline-form inline-form-tight">
        <input
          className="input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          maxLength={20}
          placeholder={kind === "genre" ? t.form.newGenre : t.form.newScene}
          aria-label={kind === "genre" ? t.form.newGenreLabel : t.form.newSceneLabel}
          enterKeyHint="done"
          autoComplete="off"
        />
        <button type="button" className="btn btn-soft" onClick={add} disabled={!text.trim() || full}>
          {t.form.addTag}
        </button>
      </div>
      {full && <p className="hint">{t.form.tagsFull}</p>}
    </div>
  );
}
