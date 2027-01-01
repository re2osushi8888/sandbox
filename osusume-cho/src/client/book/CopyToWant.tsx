import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useState } from "react";
import type { CopiesResponse, Me, OwnerPlace } from "../../shared/types";
import { ApiFailure, messageOf, ownerApi } from "../lib/api";
import { navigate } from "../lib/nav";
import { copiesOptions, friendBookOptions, ownerKeys, patchData, upsertIn } from "../lib/queries";
import { toast } from "../ui/feedback";
import { IconHeart } from "../ui/icons";

interface Copying {
  token: string;
  copiedIds: string[];
}
/** 友達の帳面を、自分の帳面がある人が開いているときだけ入る。ほかの画面（自分の帳面、友達からの見え方）では null */
const Ctx = createContext<Copying | null>(null);

/** 友達の帳面を包む。足せるかどうかは裏で確かめ、分からない・足せないときは、何も出さず何も言わない */
export function CopyFrom({ token, children }: { token: string; children: ReactNode }) {
  const { data } = useQuery(copiesOptions(token));
  return <Ctx.Provider value={data?.canCopy ? { token, copiedIds: data.copiedIds } : null}>{children}</Ctx.Provider>;
}

/** 詳細に出す「行きたいに追加」 */
export function CopyToWant({ placeId }: { placeId: string }) {
  const copying = useContext(Ctx);
  return copying && <CopyButton placeId={placeId} {...copying} />;
}

function CopyButton({ placeId, token, copiedIds }: Copying & { placeId: string }) {
  const client = useQueryClient();
  const [state, setState] = useState<"idle" | "busy" | "added">("idle");

  const add = async () => {
    setState("busy");
    const { queryKey } = copiesOptions(token);
    try {
      const { place, added } = await ownerApi.copyPlace(token, placeId);
      // 端末に残っている自分の一覧にも書き、「行きたい」を開いたときすぐ出す。古い一覧かもしれないので、開いたときに取り直す
      const me = client.getQueryData<Me>(ownerKeys.me);
      if (me) {
        const places = ownerKeys.places(me.id);
        await patchData<OwnerPlace[]>(client, places, (all) => upsertIn(all, place));
        void client.invalidateQueries({ queryKey: places, exact: true });
      }
      await patchData<CopiesResponse>(client, queryKey, (data) => ({ ...data, copiedIds: [...new Set([...data.copiedIds, placeId])] }));
      setState(added ? "added" : "idle");
    } catch (error) {
      setState("idle");
      toast(messageOf(error), "error");
      // ログインが切れていればボタンが消え、見せるのをやめた場所なら帳面から消える
      void client.invalidateQueries({ queryKey, exact: true });
      if (error instanceof ApiFailure && error.kind === "not_found") void client.invalidateQueries({ queryKey: friendBookOptions(token).queryKey, exact: true });
    }
  };

  const copied = state === "added" || copiedIds.includes(placeId);
  return (
    <div className="copy" role="status">
      {state === "added" ? (
        <>
          <p className="copy-done">行きたいに追加しました</p>
          <button type="button" className="btn btn-soft" onClick={() => navigate("/?tab=want")}>
            見る
          </button>
        </>
      ) : (
        <button type="button" className={`btn btn-block ${copied ? "btn-soft" : "btn-primary"}`} disabled={copied || state === "busy"} onClick={() => void add()}>
          <IconHeart size={18} />
          {copied ? "追加ずみ" : "行きたいに追加"}
        </button>
      )}
    </div>
  );
}
