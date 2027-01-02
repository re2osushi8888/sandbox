import { t } from "../i18n";
export function formatMonth(month: string | null): string | null {
  const m = month && /^(\d{4})-(\d{2})$/.exec(month);
  return m ? t.month(Number(m[1]), Number(m[2])) : null;
}

export function currentMonth(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function daysLeft(expiresAt: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 86_400_000));
}
