import { t } from "../i18n";
import { IconMap, IconPlus, IconUsers } from "./icons";

export type Tab = "home" | "friends";

/** 下の3つ。自分の地図 / ＋ / 友達 */
export function TabBar({ active, onHome, onAdd, onFriends }: { /** どれでもない画面では無し */ active?: Tab; onHome: () => void; onAdd: () => void; onFriends: () => void }) {
  return (
    <nav className="tabbar" aria-label={t.nav.label}>
      <button type="button" className="tab" aria-current={active === "home" ? "page" : undefined} onClick={onHome}>
        <IconMap />
        <span>{t.nav.home}</span>
      </button>
      <button type="button" className="tab-add" data-tour="add" onClick={onAdd} aria-label={t.nav.add}>
        <IconPlus size={24} />
      </button>
      <button type="button" className="tab" data-tour="friends" aria-current={active === "friends" ? "page" : undefined} onClick={onFriends}>
        <IconUsers />
        <span>{t.nav.friends}</span>
      </button>
    </nav>
  );
}
