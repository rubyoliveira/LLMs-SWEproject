import crypto from 'node:crypto';
import type { Category, WalletCard } from '../src/engine/types.ts';
import { productById } from '../src/engine/catalog.ts';
import { evaluateCard } from '../src/engine/recommend.ts';
import { findMerchants } from '../src/engine/merchants.ts';
import { iso } from '../src/engine/dates.ts';
import type { Store } from './db.ts';

const sample = (productId: string, last4: string, balance: number, creditLimit: number, statementDay: number, enrolledCredits: string[] = []): WalletCard => {
  const p = productById(productId)!;
  return { id: `sample-${productId}`, productId, name: p.name, last4, network: p.network, balance, creditLimit, statementDay, active: true, enrolledCredits, source: 'sample' };
};

/** Sample wallet for the "Try the demo" button. Everything here is made up and labelled as sample data. */
export function seedDemo(store: Store, userId: string, now: Date) {
  const cards = [
    sample('amex-gold', '4011', 842.16, 12000, 3, ['gold-dining', 'gold-dunkin', 'gold-uber']),
    sample('chase-sapphire-preferred', '2288', 640, 9000, 16),
    sample('citi-double-cash', '6190', 265.3, 8000, 21),
  ];
  for (const c of cards) store.saveCard(userId, c);
  store.saveSettings(userId, { checkingBalance: 2600, emergencyBuffer: 200 });
  const rows: [string, Category, number, number, string][] = [
    ['Target', 'superstore', 48.6, 24, 'citi-double-cash'],
    ['Netflix', 'streaming', 17.99, 20, 'chase-sapphire-preferred'],
    ['Chipotle', 'dining', 18.2, 16, 'amex-gold'],
    ['Delta', 'flights', 112.5, 11, 'chase-sapphire-preferred'],
    ["Trader Joe's", 'grocery', 52.4, 8, 'amex-gold'],
    ['Shell', 'gas', 41.1, 5, 'chase-sapphire-preferred'],
    ['Whole Foods', 'grocery', 84.15, 3, 'amex-gold'],
    ['Shake Shack', 'dining', 24, 1, 'amex-gold'],
  ];
  for (const [merchant, category, amount, daysAgo, pid] of rows) {
    const card = cards.find((c) => c.productId === pid)!;
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
    const r = evaluateCard(card, { merchant: findMerchants(merchant).found[0] ?? null, category, amount }, [], date);
    store.addTxn(userId, {
      id: crypto.randomUUID(), merchant, category, amount, date: iso(date), cardId: card.id, cardName: card.name,
      rewardValue: r.rewardValue ?? 0, creditId: null, creditApplied: 0,
    });
  }
}
