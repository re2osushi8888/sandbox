import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useState } from "react";
import type { Me, OwnerPlace } from "../../shared/types";
import { t } from "../i18n";
import { ApiFailure, type CopySource, type LinkKind, messageOf, ownerApi } from "../lib/api";
import { navigate } from "../lib/nav";
import { copiesOptions, friendBookOptions, listBookOptions, ownerKeys, patchData, savedListOptions, upsertIn } from "../lib/queries";
import { toast } from "../ui/feedback";
import { IconBookmark, IconPlus } from "../ui/icons";

/** どこから足すか。友達の帳面（b）・リストのリンク（l）・保存したリスト */
type From = { kind: LinkKind; token: string } | { kind: "saved"; userId: string; listId: string };
interface Copying {
  from: From;
  copiedIds: string[];
}
/** 友達の帳面を、自分の帳面がある人が開いているときだけ入る。ほかの画面（自分の帳面、友達からの見え方）では null */
const Ctx = createContext<Copying | null>(null);

/** 友達の帳面を包む。足せるかどうかは裏で確かめ、分からない・足せないときは、何も出さず何も言わない */
export function CopyFrom(props: { children: ReactNode } & ({ token: string; kind?: LinkKind } | { saved: { userId: string; listId: string; copiedIds: string[] } })) {
  return "saved" in props ? <FromSaved {...props} /> : <FromLink {...props} />;
}

function FromLink({ token, kind = "b", children }: { token: string; kind?: LinkKind; children: ReactNode }) {
  const { data } = useQuery(copiesOptions(token, kind));
  return <Ctx.Provider value={data?.canCopy ? { from: { kind, token }, copiedIds: data.copiedIds } : null}>{children}</Ctx.Provider>;
}

function FromSaved({ saved, children }: { saved: { userId: string; listId: string; copiedIds: string[] }; children: ReactNode }) {
  return <Ctx.Provider value={{ from: { kind: "saved", userId: saved.userId, listId: saved.listId }, copiedIds: saved.copiedIds }}>{children}</Ctx.Provider>;
}

/** 詳細に出す「行きたいに追加」 */
export function CopyToWant({ placeId }: { placeId: string }) {
  const copying = useContext(Ctx);
  return copying && <CopyButton placeId={placeId} {...copying} />;
}

/** 友達の帳面の行に出す「＋ 行きたい」。足してあれば「追加ずみ」 */
export function CopyRowButton({ placeId }: { placeId: string }) {
  const copying = useContext(Ctx);
  return copying && <RowButton placeId={placeId} {...copying} />;
}

const sourceOf = (from: From): CopySource => (from.kind === "saved" ? { savedListId: from.listId } : from.kind === "l" ? { listToken: from.token } : { token: from.token });

/** 「追加ずみ」の一覧がある取得と、見えなくなった場所を消すために取り直す取得 */
const keysOf = (from: From) =>
  from.kind === "saved"
    ? { copies: savedListOptions(from.userId, from.listId).queryKey, book: savedListOptions(from.userId, from.listId).queryKey }
    : { copies: copiesOptions(from.token, from.kind).queryKey, book: (from.kind === "l" ? listBookOptions(from.token) : friendBookOptions(from.token)).queryKey };

function useCopy({ placeId, from, copiedIds }: Copying & { placeId: string }) {
  const client = useQueryClient();
  const [state, setState] = useState<"idle" | "busy" | "added">("idle");

  const add = async () => {
    setState("busy");
    const keys = keysOf(from);
    try {
      const { place, added } = await ownerApi.copyPlace(sourceOf(from), placeId);
      // 端末に残っている自分の一覧にも書き、「行きたい」を開いたときすぐ出す。古い一覧かもしれないので、開いたときに取り直す
      const me = client.getQueryData<Me>(ownerKeys.me);
      if (me) {
        const places = ownerKeys.places(me.id);
        await patchData<OwnerPlace[]>(client, places, (all) => upsertIn(all, place));
        void client.invalidateQueries({ queryKey: places, exact: true });
      }
      await patchData<{ copiedIds: string[] }>(client, keys.copies, (data) => ({ ...data, copiedIds: [...new Set([...data.copiedIds, placeId])] }));
      setState(added ? "added" : "idle");
    } catch (error) {
      setState("idle");
      toast(messageOf(error), "error");
      // ログインが切れていればボタンが消え、見せるのをやめた場所なら帳面から消える
      void client.invalidateQueries({ queryKey: keys.copies, exact: true });
      if (error instanceof ApiFailure && error.kind === "not_found") void client.invalidateQueries({ queryKey: keys.book, exact: true });
    }
  };

  return { add, state, copied: state === "added" || copiedIds.includes(placeId) };
}

function RowButton(props: Copying & { placeId: string }) {
  const { add, state, copied } = useCopy(props);
  return (
    <button type="button" className={`brow-add ${copied ? "is-added" : ""}`} disabled={copied || state === "busy"} onClick={() => void add()}>
      {!copied && <IconPlus size={15} />}
      {copied ? t.copy.already : t.want}
    </button>
  );
}

function CopyButton(props: Copying & { placeId: string }) {
  const { add, state, copied } = useCopy(props);
  return (
    <div className="copy" role="status">
      {state === "added" ? (
        <>
          <p className="copy-done">{t.copy.added}</p>
          <button type="button" className="btn btn-soft" onClick={() => navigate("/?st=want")}>
            {t.copy.open}
          </button>
        </>
      ) : (
        <button type="button" className={`btn btn-block ${copied ? "btn-soft" : "btn-want"}`} disabled={copied || state === "busy"} onClick={() => void add()}>
          <IconBookmark size={18} />
          {copied ? t.copy.already : t.copy.add}
        </button>
      )}
    </div>
  );
}
