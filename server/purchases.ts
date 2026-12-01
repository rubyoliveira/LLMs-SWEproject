import type { Category, Txn, WalletCard } from '../src/engine/types.ts';
import { productById } from '../src/engine/catalog.ts';
import { MERCHANTS } from '../src/engine/merchants.ts';
import { evaluateCard } from '../src/engine/recommend.ts';
import type { Store } from './db.ts';

/** Turns a bank's card transactions into Spending entries. */

// Money moving around, not purchases.
const NOT_SPENDING = /^(LOAN_|TRANSFER_|INCOME|BANK_FEES)/;

// Plaid's category -> ours. Anything not listed counts as 'other'.
const FROM_PLAID: [RegExp, Category][] = [
  [/^FOOD_AND_DRINK_GROCERIES$/, 'grocery'],
  [/^FOOD_AND_DRINK_(RESTAURANT|FAST_FOOD|COFFEE)/, 'dining'],
  [/^TRANSPORTATION_GAS$/, 'gas'],
  [/^TRANSPORTATION_TAXIS_AND_RIDE_SHARES$/, 'rideshare'],
  [/^TRANSPORTATION_(PUBLIC_TRANSIT|PARKING|TOLLS)$/, 'transit'],
  [/^TRAVEL_FLIGHTS$/, 'flights'],
  [/^TRAVEL_LODGING$/, 'hotels'],
  [/^TRAVEL_/, 'travel'],
  [/^ENTERTAINMENT_/, 'entertainment'],
  [/^MEDICAL_PHARMACIES/, 'drugstore'],
  [/^GENERAL_MERCHANDISE_SUPERSTORES$/, 'superstore'],
  [/^GENERAL_MERCHANDISE_/, 'retail'],
  [/^RENT_AND_UTILITIES_(GAS_AND_ELECTRICITY|INTERNET_AND_CABLE|SEWAGE|TELEPHONE|WATER|OTHER)/, 'utilities'],
];

const knownStore = (name: string) => MERCHANTS.find((m) => !m.alternatives && m.id !== 'shack' && m.aliases.includes(name.toLowerCase())) ?? null;

/** One Plaid transaction, or null if it isn't a purchase. Rewards are filled in by `reprice`. */
export function fromPlaid(t: any, card: WalletCard, itemRowId: string): Txn | null {
  const pfc = t.personal_finance_category ?? {};
  const currency = t.iso_currency_code ?? t.unofficial_currency_code;
  if (NOT_SPENDING.test(pfc.primary ?? '') || typeof t.amount !== 'number' || t.amount === 0) return null;
  if ((currency && currency !== 'USD') || !/^\d{4}-\d\d-\d\d$/.test(t.date ?? '')) return null;
  const name = String(t.merchant_name || t.name || 'Purchase').slice(0, 60);
  const store = knownStore(name);
  // When Plaid itself isn't sure of the category, count it at the card's base rate.
  const sure = pfc.confidence_level !== 'LOW' && pfc.confidence_level !== 'UNKNOWN';
  const category = store?.category ?? (sure ? FROM_PLAID.find(([re]) => re.test(pfc.detailed ?? ''))?.[1] : undefined) ?? 'other';
  return {
    id: `plaid-${t.transaction_id}`, merchant: name, category, amount: t.amount, date: t.authorized_date && t.authorized_date <= t.date ? t.authorized_date : t.date,
    cardId: card.id, cardName: card.name, rewardValue: null, creditId: null, creditApplied: 0,
    plaidItemId: itemRowId, merchantId: store?.id ?? null, pending: Boolean(t.pending),
  };
}

const days = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86400_000;

/** Replace this bank's purchases from `since` on with what the bank says now. */
export function importPurchases(store: Store, userId: string, itemRowId: string, raw: any[], since: string) {
  const cards = new Map(store.cards(userId).filter((c) => c.plaidItemId === itemRowId).map((c) => [c.id, c]));
  const all = store.txns(userId);
  // A purchase the user already saved with "I used this card" must not be counted twice.
  const typed = all.filter((t) => !t.plaidItemId);
  for (const t of all) if (t.plaidItemId === itemRowId && t.date >= since) store.deleteTxn(userId, t.id);
  const paid = new Map([...cards.keys()].map((id) => [id, [] as { date: string; amount: number }[]]));
  for (const r of raw) {
    // Banks report a payment as money in; Plaid's sandbox reports it as money out. Either way it's a payment.
    if (/^LOAN_PAYMENTS/.test(r.personal_finance_category?.primary ?? '') && typeof r.amount === 'number') paid.get(`plaid-${r.account_id}`)?.push({ date: r.date, amount: Math.abs(r.amount) });
    const card = cards.get(`plaid-${r.account_id}`);
    const t = card && fromPlaid(r, card, itemRowId);
    if (!t) continue;
    const i = typed.findIndex((m) => m.amount === t.amount && (m.cardId === t.cardId || m.cardName === t.cardName) && days(r.date, m.date) >= -1 && days(r.date, m.date) <= 5);
    if (i >= 0) typed.splice(i, 1);
    else { store.deleteTxn(userId, t.id); store.addTxn(userId, t); }
  }
  for (const [id, payments] of paid) store.saveCard(userId, { ...cards.get(id)!, payments });
  reprice(store, userId);
}

/** Work out rewards on bank purchases, oldest first so caps and monthly credits run down in order. */
export function reprice(store: Store, userId: string) {
  const cards = new Map(store.cards(userId).map((c) => [c.id, c]));
  const before: Txn[] = [];
  for (const t of store.txns(userId).reverse()) {
    const card = cards.get(t.cardId);
    if (t.plaidItemId && card) {
      t.cardName = card.name;
      Object.assign(t, { rewardValue: null, creditId: null, creditApplied: 0 });
      if (productById(card.productId) || card.customRates) {
        const refund = t.amount < 0;
        const merchant = MERCHANTS.find((m) => m.id === t.merchantId) ?? null;
        const r = evaluateCard(refund ? { ...card, enrolledCredits: [] } : card, { merchant, category: t.category, amount: Math.abs(t.amount) }, before, new Date(`${t.date}T12:00:00`));
        t.rewardValue = refund ? -(r.rewardValue ?? 0) : r.rewardValue;
        t.creditId = r.creditId;
        t.creditApplied = r.creditApplied;
      }
      store.updateTxn(userId, t);
    }
    before.push(t);
  }
}
