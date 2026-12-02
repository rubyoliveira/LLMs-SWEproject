import { describe, expect, it } from 'vitest';
import { interpret } from '../src/engine/interpret.ts';
import { owedWarning, safeSpend } from '../src/engine/recommend.ts';
import { nextStatementDate, iso } from '../src/engine/dates.ts';
import type { WalletCard } from '../src/engine/types.ts';
import { card, NOW } from './helpers.ts';

const run = (prompt: string, cards: WalletCard[], checking: number | null = 820, buffer = 200) => {
  const p = interpret(prompt);
  if (p.status !== 'ok') throw new Error(JSON.stringify(p));
  return safeSpend(p, prompt, cards, [], { checkingBalance: checking, emergencyBuffer: buffer }, NOW);
};
const starter = card('citi-double-cash', { creditLimit: 500 });

describe('Spending warning', () => {
  const w = (owed: number, checkingBalance: number | null, checkingStale = false) => owedWarning(owed, { checkingBalance, emergencyBuffer: 200, checkingStale });
  it('shows when more is owed than is in checking', () => expect(w(5430, 110)?.reason).toBe("You owe $5430.00 on your cards and have $110.00 in checking. You're $5320.00 over."));
  it('not when checking covers it, exactly or more, or is unknown', () => expect([w(100, 100), w(0, 0), w(50, 820), w(900, null)]).toEqual([null, null, null, null]));
  it('negative checking', () => expect([w(0, -5)?.headline, w(-20, -5)?.headline]).toEqual(['Your checking balance is below zero.', 'Your checking balance is below zero.']));
  it('says when the balance is out of date', () => expect(w(900, 100, true)?.reason).toContain('out of date'));
});

describe('Safe-spend', () => {
  it('$180 on a $500 limit: pay $130 early', () => {
    const r = run('Can I afford $180 headphones?', [starter]);
    expect([r.verdict, r.payEarly, r.utilAfter, r.checkingAfter, r.payBy]).toEqual(['pay_early', 130, 36, 640, '2026-12-15']);
  });
  it('Plaid Diamond, $180 with $190 in checking: the purchase and the pay-down are separate numbers', () => {
    const r = run('Can I afford $180 headphones?', [card('plaid-diamond', { balance: 410, creditLimit: 2000 })], 190);
    expect([r.balanceBefore, r.balanceAfter, r.utilBefore, r.utilAfter, r.payEarly]).toEqual([410, 590, 20.5, 29.5, 390]);
    expect([r.verdict, r.checkingAfter]).toEqual(['not_safe', 10]);
    expect(r.headline).toContain('already below your $200.00 cushion');
    expect(r.reason).toBe('Your checking account balance is $190.00. Paying for this would leave $10.00.');
  });
  it('enough for the purchase but not the pay-down: blames the balance, not the purchase', () => {
    const r = run('Can I afford $50 shoes?', [card('plaid-diamond', { balance: 410, creditLimit: 2000 })], 400);
    expect([r.verdict, r.checkingAfter, r.payEarly, r.checkingAfterPayEarly]).toEqual(['not_safe', 350, 260, 140]);
    expect(r.headline).toContain('already owe too much');
  });
  it('over the limit is still a no, even with little cash', () => expect(run('Can I buy $600 shoes?', [starter], 100).verdict).toBe('not_safe'));
  it('a card that can take it safely beats one that needs care', () => {
    const r = run('Can I afford $180 headphones?', [card('plaid-diamond', { balance: 1990, creditLimit: 2000 }), card('citi-double-cash')], 820);
    expect([r.cardId, r.verdict]).toEqual(['citi-double-cash', 'safe']);
  });
  it('small purchase is safe', () => expect(run('Can I buy $40 shoes?', [starter]).verdict).toBe('safe'));
  it('over the limit', () => expect(run('Can I put a $640 flight on my card?', [starter], 5000).headline).toContain('$140.00 over'));
  it('counts the existing balance', () => expect(run('Can I buy $100 shoes?', [{ ...starter, balance: 450 }], 5000).verdict).toBe('not_safe'));
  it('never says safe when it would break the cushion', () => expect(run('Can I buy $40 shoes?', [starter], 220).verdict).toBe('not_safe'));
  it('exactly at the cushion is allowed', () => expect(run('Can I buy $40 shoes?', [starter], 240).verdict).toBe('safe'));
  it('unknown checking balance: asks, no made-up number', () => {
    const r = run('Can I buy $40 shoes?', [starter], null);
    expect([r.verdict, r.checkingAfter]).toEqual(['need_info', null]);
  });
  it('unknown limit: asks', () => expect(run('Can I buy $40 shoes?', [{ ...starter, creditLimit: null }]).verdict).toBe('need_info'));
  it('out-of-date bank balance: asks', () => {
    const old = { ...starter, source: 'plaid' as const, lastSyncedAt: '2026-11-28T00:00:00Z' };
    expect(run('Can I buy $40 shoes?', [old]).verdict).toBe('need_info');
  });
  it('uses the card named in the question', () => {
    const r = run('Can I put $40 shoes on my Savor?', [card('citi-double-cash'), card('capital-one-savor')]);
    expect(r.cardId).toBe('capital-one-savor');
  });
  it('statement dates handle short months', () => {
    expect(iso(nextStatementDate(31, new Date(2027, 1, 10)))).toBe('2027-02-28');
    expect(iso(nextStatementDate(31, new Date(2028, 1, 10)))).toBe('2028-02-29');
    expect(iso(nextStatementDate(5, new Date(2026, 11, 20)))).toBe('2027-01-05');
  });
});
