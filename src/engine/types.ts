export const CATEGORIES = [
  'dining', 'grocery', 'online_grocery', 'superstore', 'wholesale', 'gas', 'drugstore',
  'flights', 'hotels', 'rideshare', 'transit', 'travel', 'streaming', 'entertainment',
  'retail', 'utilities', 'other',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  dining: 'Dining', grocery: 'Groceries', online_grocery: 'Online groceries', superstore: 'Superstore',
  wholesale: 'Warehouse club', gas: 'Gas', drugstore: 'Drugstore', flights: 'Flights', hotels: 'Hotels',
  rideshare: 'Rideshare', transit: 'Transit & parking', travel: 'Other travel', streaming: 'Streaming',
  entertainment: 'Entertainment', retail: 'Shopping', utilities: 'Bills & utilities', other: 'Everything else',
};

export const isCategory = (x: unknown): x is Category => CATEGORIES.includes(x as Category);

export type Network = 'amex' | 'visa' | 'mastercard' | 'discover';

/** A card in one user's wallet. Anything we do not know is null, never a made-up default. */
export interface WalletCard {
  id: string;
  /** Key into CARD_PRODUCTS. null means we don't know which product this is. */
  productId: string | null;
  /** Rates the user typed in for a card we have no verified terms for. */
  customRates?: { base: number; rates: Partial<Record<Category, number>> } | null;
  name: string;
  last4: string | null;
  network: Network | null;
  balance: number;
  creditLimit: number | null;
  statementDay: number | null;
  active: boolean;
  /** Ids of credits the user says they enrolled in. */
  enrolledCredits: string[];
  source: 'manual' | 'plaid' | 'sample';
  plaidItemId?: string | null;
  lastSyncedAt?: string | null;
  syncError?: string | null;
  /** Recent card payments, from the bank. */
  payments?: { date: string; amount: number }[];
}

export interface Txn {
  id: string;
  merchant: string;
  category: Category;
  amount: number;
  date: string; // YYYY-MM-DD
  cardId: string;
  cardName: string;
  /** null when we don't know the card's rewards. */
  rewardValue: number | null;
  creditId: string | null;
  creditApplied: number;
  /** Set when the purchase came from a linked bank. */
  plaidItemId?: string;
  merchantId?: string | null;
  pending?: boolean;
}

export interface Settings {
  checkingBalance: number | null;
  emergencyBuffer: number;
  /** Set when the checking balance came from a linked bank that is out of date. */
  checkingStale?: boolean;
  /** The linked bank the checking balance came from. Missing when the user typed it. */
  checkingFrom?: { bank: string; at: string };
}
