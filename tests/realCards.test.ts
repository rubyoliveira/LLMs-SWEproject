/**
 * Real-card validation. Expected values are typed by hand from the issuer pages
 * (read 2026-11-30, URLs in src/engine/catalog.ts), NOT computed by our own code.
 */
import { describe, expect, it } from 'vitest';
import { productById } from '../src/engine/catalog.ts';
import { interpret } from '../src/engine/interpret.ts';
import { evaluateCard, rank } from '../src/engine/recommend.ts';
import { findMerchants } from '../src/engine/merchants.ts';
import type { Category, Txn } from '../src/engine/types.ts';
import { card, NOW } from './helpers.ts';

const TERMS: { id: string; fee: number; per100: Partial<Record<Category, number>> }[] = [
  // Dollars back on a $100 purchase at 1 cent per point.
  { id: 'amex-gold', fee: 325, per100: { dining: 4, grocery: 4, flights: 3, superstore: 1, wholesale: 1, gas: 1, retail: 1 } },
  { id: 'chase-sapphire-preferred', fee: 95, per100: { dining: 3, gas: 3, streaming: 3, online_grocery: 3, flights: 2, hotels: 2, transit: 2, grocery: 1, superstore: 1, retail: 1 } },
  { id: 'chase-freedom-unlimited', fee: 0, per100: { dining: 3, drugstore: 3, grocery: 1.5, gas: 1.5, retail: 1.5 } },
  { id: 'citi-double-cash', fee: 0, per100: { dining: 2, grocery: 2, gas: 2, flights: 2, retail: 2, other: 2 } },
  { id: 'capital-one-savor', fee: 0, per100: { dining: 3, grocery: 3, entertainment: 3, streaming: 3, superstore: 1, wholesale: 1, gas: 1 } },
  { id: 'wells-fargo-active-cash', fee: 0, per100: { dining: 2, grocery: 2, gas: 2, retail: 2, other: 2 } },
];

describe('Real cards match issuer terms', () => {
  for (const t of TERMS) {
    it(t.id, () => {
      expect(productById(t.id)?.annualFee).toBe(t.fee);
      for (const [category, back] of Object.entries(t.per100)) {
        const r = evaluateCard(card(t.id), { merchant: null, category: category as Category, amount: 100 }, [], NOW);
        expect({ category, back: r.rewardValue }).toEqual({ category, back });
      }
    });
  }
});

describe('Amex Gold credits and caps', () => {
  const gold = card('amex-gold', { enrolledCredits: ['gold-dining', 'gold-dunkin', 'gold-uber'] });
  const at = (place: string, category: Category, amount: number, txns: Txn[] = [], c = gold) =>
    evaluateCard(c, { merchant: findMerchants(place).found[0], category, amount }, txns, NOW);
  const spent = (x: Partial<Txn>): Txn => ({ id: '1', merchant: '', category: 'dining', amount: 0, date: '2026-11-05', cardId: 'amex-gold', cardName: '', rewardValue: 0, creditId: null, creditApplied: 0, ...x });

  it('Shake Shack is not a dining-credit partner', () => {
    const r = at('Shake Shack', 'dining', 24);
    expect([r.creditApplied, r.earned, r.totalValue]).toEqual([0, 96, 0.96]);
  });
  it('Five Guys gets the $10 credit', () => {
    const r = at('Five Guys', 'dining', 24);
    expect([r.creditApplied, r.earned, r.totalValue]).toEqual([10, 96, 10.96]);
  });
  it('no credit without enrollment', () => expect(at('Five Guys', 'dining', 24, [], card('amex-gold')).creditApplied).toBe(0));
  it('credit never exceeds the purchase', () => expect(at('Dunkin', 'dining', 5).creditApplied).toBe(5));
  it('credit already used this month is not offered again', () => expect(at('Five Guys', 'dining', 24, [spent({ creditId: 'gold-dining', creditApplied: 10 })]).creditApplied).toBe(0));
  it('credit resets next month', () => expect(at('Five Guys', 'dining', 24, [spent({ creditId: 'gold-dining', creditApplied: 10, date: '2026-10-31' })]).creditApplied).toBe(10));
  it('Uber Cash lowers the charge, so fewer points', () => {
    const r = at('Uber', 'rideshare', 24);
    expect([r.creditApplied, r.earned]).toEqual([10, 14]);
  });
  it('groceries drop to 1x past $25,000 a year', () => {
    expect(at('Whole Foods', 'grocery', 200, [spent({ category: 'grocery', amount: 24900 })]).earned).toBe(100 * 4 + 100);
    expect(at('Whole Foods', 'grocery', 100, [spent({ category: 'grocery', amount: 25000 })]).earned).toBe(100);
  });
  it('Lyft earns 5x on Sapphire until 2027-09-30, then 2x', () => {
    const lyft = { merchant: findMerchants('Lyft').found[0], category: 'rideshare' as Category, amount: 20 };
    expect(evaluateCard(card('chase-sapphire-preferred'), lyft, [], NOW).earned).toBe(100);
    expect(evaluateCard(card('chase-sapphire-preferred'), lyft, [], new Date(2027, 9, 1)).earned).toBe(40);
  });
});

describe('Everyday purchases, all six cards in the wallet', () => {
  const wallet = TERMS.map((t) => card(t.id));
  const CASES: [string, string, number][] = [
    // prompt, right card, dollars back
    ['Chipotle $18', 'amex-gold', 0.72],
    ['Lunch at Shake Shack for $24. Which card?', 'amex-gold', 0.96],
    ['Whole Foods $85', 'amex-gold', 3.4],
    ['Trader Joes for 62.50', 'amex-gold', 2.5],
    ['filling up at Shell $45', 'chase-sapphire-preferred', 1.35],
    ['Netflix $17.99', 'chase-sapphire-preferred', 0.54],
    ['Lyft home $20', 'chase-sapphire-preferred', 1],
    ['CVS $30', 'chase-freedom-unlimited', 0.9],
    ['movie tickets $32', 'capital-one-savor', 0.96],
    ['flight on Delta $350', 'amex-gold', 10.5],
    ['groceries at Target $60', 'citi-double-cash', 1.2],
    ['Costco $140', 'wells-fargo-active-cash', 2.8],
    ['Best Buy $120', 'citi-double-cash', 2.4],
    ['Donating $50 to church', 'citi-double-cash', 1],
  ];
  for (const [prompt, expected, back] of CASES) {
    it(prompt, () => {
      const p = interpret(prompt);
      if (p.status !== 'ok') throw new Error(JSON.stringify(p));
      const top = rank(p, wallet, [], NOW).results[0];
      expect([top.cardId, top.totalValue]).toEqual([expected, back]);
    });
  }
  it('a card that would go over its limit is not recommended', () => {
    const p = interpret('Chipotle $18');
    if (p.status !== 'ok') throw new Error();
    const r = rank(p, [card('amex-gold', { balance: 9990 }), card('citi-double-cash')], [], NOW);
    expect(r.results.map((x) => x.cardId)).toEqual(['citi-double-cash']);
  });
  it('no amount given means no dollar figures', () => {
    const p = interpret('Which card for groceries?');
    if (p.status !== 'ok') throw new Error();
    const top = rank(p, wallet, [], NOW).results[0];
    expect([top.cardId, top.rate, top.totalValue, top.earned]).toEqual(['amex-gold', 4, null, null]);
  });
});
