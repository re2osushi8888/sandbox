import { type ReactNode, useState } from "react";
import type { FriendLink } from "../../shared/types";
import { t } from "../i18n";
import { IconChevron } from "../ui/icons";
import { LinkBox } from "../ui/parts";
import { Sheet, useSheetClose } from "../ui/Sheet";

interface BodyProps {
  title: string;
  /** 友達リンク（/b/:token）の後ろに付ける ?… */
  query: string;
  /** 友達に見える場所の数。0 なら、送る相手を選ばせない */
  count: number;
  /** 何が見えるかの説明 */
  children: ReactNode;
  friends: FriendLink[];
  onGoFriends: () => void;
}

function Body({ title, query, count, children, friends, onGoFriends }: BodyProps) {
  const close = useSheetClose();
  const active = friends.filter((f) => !f.revokedAt);
  const [picked, setPicked] = useState<FriendLink | null>(null);
  return (
    <div className="sheet-body pad">
      <h2 className="sheet-title">{title}</h2>
      <div className="sheet-lead" role={count === 0 ? "alert" : undefined}>
        {children}
      </div>
      {count === 0 ? null : active.length === 0 ? (
        <div className="empty-inline">
          <p>{t.send.noFriends}</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              close();
              onGoFriends();
            }}
          >
            {t.send.makeLink}
          </button>
        </div>
      ) : picked ? (
        <>
          <p className="field-label">{t.send.linkFor(picked.name)}</p>
          <LinkBox url={`${location.origin}/b/${picked.token}${query}`} shareTitle={t.appName} />
          <button type="button" className="link-btn link-block" onClick={() => setPicked(null)}>
            {t.send.another}
          </button>
        </>
      ) : (
        <ul className="rows">
          {active.map((f) => (
            <li key={f.id}>
              <button type="button" className="row" onClick={() => setPicked(f)}>
                <span className="row-main">{f.name}</span>
                <IconChevron size={18} className="row-chev" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 相手の友達を選んで、そのまま開けるリンクを出す */
export function SendLink({ onClose, ...body }: BodyProps & { onClose: () => void }) {
  return (
    <Sheet label={body.title} onClose={onClose} className="small-sheet">
      <Body {...body} />
    </Sheet>
  );
}
