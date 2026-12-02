import type { Category, Settings, Txn, WalletCard } from './engine/types';
import type { Block, CardResult, SafeSpend } from './engine/recommend';
import type { Confirmed, Option } from './engine/interpret';

export type Card = WalletCard & { stale: boolean };
export interface Bank { id: string; institution: string; status: 'ok' | 'reconnect' | 'error'; error: string | null }
export interface State {
  cards: Card[];
  txns: Txn[];
  settings: Settings;
  banks: Bank[];
  plaid: 'sandbox' | 'production' | null;
  gemini: boolean;
  message?: string;
  failed?: boolean;
  refreshed?: number;
}
export interface User { username: string; isDemo: boolean }

export type Answer =
  | { kind: 'reject'; message: string }
  | { kind: 'no_cards'; message: string; notes?: string[] }
  | { kind: 'clarify'; field: 'merchant' | 'category' | 'amount'; question: string; options: Option[]; confirm: Confirmed; ai?: boolean }
  | ({ kind: 'blocked' } & Block)
  | { kind: 'safe'; safe: SafeSpend; merchant: string | null }
  | {
    kind: 'pick'; merchant: string | null; merchantId: string | null; category: Category; categoryLabel: string;
    amount: number | null; results: CardResult[]; notes: string[]; confirm: Confirmed;
  };

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Can't reach the server.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? 'Something went wrong.', res.status);
  return data as T;
}

export const dollars = (x: number) => x.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
export const niceDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
