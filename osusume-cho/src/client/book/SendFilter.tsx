import { useMemo } from "react";
import type { FriendLink } from "../../shared/types";
import { t } from "../i18n";
import { type AnyPlace, type Filter, queryForFilter } from "../lib/filter";
import { planSend } from "../lib/sendFilter";
import { SendLink } from "./SendLink";

interface Props {
  places: AnyPlace[];
  filter: Filter;
  friends: FriendLink[];
  onGoFriends: () => void;
  onClose: () => void;
}

export function SendFilter({ places, filter, ...rest }: Props) {
  // リンクに付ける条件は、友達に見える場所だけから作り直す（自分だけの場所のタグや言葉を載せない）
  // 状態と地図の範囲は、リンクに載せない（件数が合わなくなる）
  const plan = useMemo(() => planSend(places, { ...filter, status: "", bounds: null }), [places, filter]);
  return (
    <SendLink title={t.send.filterTitle} query={queryForFilter(plan.filter)} count={plan.count} {...rest}>
      <p>
        {plan.count === 0
          ? t.send.none
          : t.send.some(plan.count)}
      </p>
      {(plan.droppedTags.length > 0 || plan.droppedText) && <p>{t.send.dropped(plan.droppedTags, plan.droppedText)}</p>}
    </SendLink>
  );
}
