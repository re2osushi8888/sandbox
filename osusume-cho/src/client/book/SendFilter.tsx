import { useMemo } from "react";
import type { FriendLink } from "../../shared/types";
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
  const plan = useMemo(() => planSend(places, filter), [places, filter]);
  const dropped = [...plan.droppedTags.map((t) => `「${t}」`), ...(plan.droppedText ? [`検索「${plan.droppedText}」`] : [])];
  return (
    <SendLink title="この条件で送る" query={queryForFilter(plan.filter)} count={plan.count} {...rest}>
      <p>
        {plan.count === 0
          ? "この条件に合う、友達に見える場所はありません。「友達みんな」で公開した場所だけが、友達に見えます。"
          : `友達に見える場所では${plan.count}か所です。友達は条件を外すと、公開中のほかの場所も見られます。`}
      </p>
      {dropped.length > 0 && <p>自分だけの場所にしか無い{dropped.join("、")}は、リンクに入れていません。</p>}
    </SendLink>
  );
}
