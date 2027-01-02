import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Invitation, PlaceList } from "../../shared/types";
import { t } from "../i18n";
import { messageOf, ownerApi } from "../lib/api";
import { canShare, copyLater, shareLink } from "../lib/device";
import { inviteLabel, withInvite } from "../lib/invite";
import { invitationsOptions, madeInviteKey, ownerKeys, patchData } from "../lib/queries";
import { toast } from "../ui/feedback";
import { LinkBox, Spinner } from "../ui/parts";
import { useSession } from "./session";

interface Made {
  id: string;
  token: string;
}

/**
 * 招待を付けて送る。招待は、共有かコピーを押したときに初めて作る。作った1本はアプリを開いている間は覚えて、
 * シートを開き直しても作り直さない（使われた・切れた・取り消したものは出さない）
 */
export function ListInvite({ list, url, title }: { list: PlaceList; url: string; title: string }) {
  const { me } = useSession();
  const client = useQueryClient();
  const key = madeInviteKey(me.id, list.id);
  const invitations = useQuery(invitationsOptions(me.id)).data;
  const [made, setMade] = useState(() => client.getQueryData<Made>(key) ?? null);
  const [busy, setBusy] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const known = made && invitations?.find((i) => i.id === made.id);
  const usable = made && (invitations === undefined || (!!known && !known.usedAt && Date.parse(known.expiresAt) > openedAt));

  const make = async (): Promise<string> => {
    const { token, ...invitation } = await ownerApi.createInvitation(inviteLabel(list.name));
    await patchData<Invitation[]>(client, ownerKeys.invitations(me.id), (all) => [invitation, ...all]);
    client.setQueryDefaults(key, { gcTime: Number.POSITIVE_INFINITY });
    client.setQueryData<Made>(key, { id: invitation.id, token });
    setMade({ id: invitation.id, token });
    return withInvite(url, token);
  };

  const send = async (how: "share" | "copy") => {
    setBusy(true);
    const link = make();
    try {
      // iPhone は、押してすぐでないとコピーできない。中身はあとから渡す
      const done = how === "copy" ? await copyLater(link) : await shareLink(await link, title, title);
      await link;
      if (!done) toast(t.listInvite.pressAgain);
      else if (how === "copy") toast(t.link.copiedToast);
    } catch (error) {
      toast(messageOf(error), "error");
    } finally {
      setBusy(false);
    }
  };

  if (made && usable) {
    return (
      <>
        <LinkBox url={withInvite(url, made.token)} shareTitle={title} shareText={title} />
        <button
          type="button"
          className="link-btn"
          onClick={() => {
            client.removeQueries({ queryKey: key });
            setMade(null);
          }}
        >
          {t.listInvite.another}
        </button>
      </>
    );
  }
  return (
    <div className="btn-col">
      {canShare() && (
        <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void send("share")}>
          {busy && <Spinner />}
          {t.listInvite.share}
        </button>
      )}
      <button type="button" className={`btn btn-block ${canShare() ? "btn-plain" : "btn-primary"}`} disabled={busy} onClick={() => void send("copy")}>
        {t.listInvite.copy}
      </button>
    </div>
  );
}
