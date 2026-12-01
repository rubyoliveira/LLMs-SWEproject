export const iso = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Next date (today included) a statement closes, clamping day 29-31 to short months. */
export function nextStatementDate(day: number, now: Date): Date {
  const inMonth = (y: number, mo: number) => new Date(y, mo, Math.min(day, new Date(y, mo + 1, 0).getDate()));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const thisMonth = inMonth(now.getFullYear(), now.getMonth());
  return thisMonth >= today ? thisMonth : inMonth(now.getFullYear(), now.getMonth() + 1);
}

export const STALE_AFTER_HOURS = 24;

/** True when a bank-linked balance is too old (or failed to refresh) to base a safety answer on. */
export function isStale(card: { source: string; lastSyncedAt?: string | null; syncError?: string | null }, now: Date): boolean {
  if (card.source !== 'plaid') return false;
  if (card.syncError || !card.lastSyncedAt) return true;
  return now.getTime() - new Date(card.lastSyncedAt).getTime() > STALE_AFTER_HOURS * 3600_000;
}
