import { CATEGORY_LABEL, type Category, type Settings, type Txn, type WalletCard } from './types.ts';
import { productById, type CardProduct } from './catalog.ts';
import type { Merchant } from './merchants.ts';
import type { Purchase } from './interpret.ts';
import { iso, isStale, nextStatementDate } from './dates.ts';

/** Every card is compared at 1 cent per point / 1% cash back. */
export const POINT_VALUE = 0.01;
const cents = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const money = (x: number) => `${x < 0 ? '-' : ''}$${Math.abs(x).toFixed(2)}`;

export interface CardResult {
  cardId: string;
  cardName: string;
  last4: string | null;
  rate: number;
  unit: 'points' | 'cash back';
  reason: string;
  /** Dollar figures exist only when the user gave an amount. */
  earned: number | null;
  rewardValue: number | null;
  creditId: string | null;
  creditTitle: string | null;
  creditApplied: number;
  totalValue: number | null;
  sourceUrl: string | null;
  checkedOn: string | null;
}

function rateFor(card: WalletCard, product: CardProduct | null, merchant: Merchant | null, category: Category, today: string) {
  if (product) {
    const x = product.unit === 'points' ? 'x points' : '%';
    const special = product.merchantRates?.find((r) => r.merchant === merchant?.id && today <= r.until);
    if (special) return { rate: special.rate, base: product.base, cap: undefined, reason: `${special.rate}${x} at ${merchant?.name} until ${special.until}` };
    const r = product.rates[category];
    if (r) return { rate: r.rate, base: product.base, cap: r.annualCap, reason: `${r.rate}${x} on ${CATEGORY_LABEL[category].toLowerCase()}` };
    return { rate: product.base, base: product.base, cap: undefined, reason: `${product.base}${x} base rate` };
  }
  const base = card.customRates?.base ?? 0;
  const own = card.customRates?.rates[category];
  return { rate: own ?? base, base, cap: undefined, reason: `${own ?? base}% (rate you entered)` };
}

export function evaluateCard(
  card: WalletCard,
  p: { merchant: Merchant | null; category: Category; amount: number | null },
  txns: Txn[],
  now: Date,
): CardResult {
  const product = productById(card.productId);
  const today = iso(now);
  const { rate, base, cap, reason } = rateFor(card, product, p.merchant, p.category, today);
  const unit = product?.unit ?? 'cash back';
  let why = product?.sandbox ? `${reason} (made-up rate for a Plaid test card)` : reason;
  let shownRate = rate;

  const credit = product?.credits.find((c) => p.merchant && c.merchants.includes(p.merchant.id) && card.enrolledCredits.includes(c.id)) ?? null;
  let creditApplied = 0;
  if (credit && p.amount !== null) {
    const used = txns
      .filter((t) => t.cardId === card.id && t.creditId === credit.id && t.date.slice(0, 7) === today.slice(0, 7))
      .reduce((s, t) => s + t.creditApplied, 0);
    creditApplied = cents(Math.min(p.amount, Math.max(0, credit.amount - used)));
  }

  // How much of this year's bonus cap is left, from purchases recorded on this card.
  const spent = cap === undefined ? 0 : txns
    .filter((t) => t.cardId === card.id && t.category === p.category && t.date.slice(0, 4) === today.slice(0, 4))
    .reduce((s, t) => s + t.amount, 0);
  const left = cap === undefined ? Infinity : Math.max(0, cap - spent);
  if (cap !== undefined && left <= 0) {
    shownRate = base;
    why = `${base}x because the ${money(cap)} yearly bonus cap is used up`;
  }

  let earned: number | null = null;
  let rewardValue: number | null = null;
  let totalValue: number | null = null;
  if (p.amount !== null) {
    const charged = credit?.kind === 'prepaid' ? cents(p.amount - creditApplied) : p.amount;
    const bonus = Math.min(charged, left);
    const raw = bonus * rate + (charged - bonus) * base;
    if (bonus > 0 && bonus < charged) why = `${rate}x on the first ${money(bonus)}, then ${base}x (yearly cap)`;
    rewardValue = cents(raw * POINT_VALUE);
    earned = unit === 'points' ? Math.round(raw) : rewardValue;
    totalValue = cents(rewardValue + creditApplied);
  }
  return {
    cardId: card.id, cardName: card.name, last4: card.last4, rate: shownRate, unit, reason: why, earned, rewardValue,
    creditId: credit && creditApplied > 0 ? credit.id : null,
    creditTitle: credit && creditApplied > 0 ? credit.title : null,
    creditApplied, totalValue,
    sourceUrl: product?.sourceUrl ?? null, checkedOn: product?.checkedOn ?? null,
  };
}

const util = (c: WalletCard) => (c.creditLimit ? c.balance / c.creditLimit : 1);
const hasRules = (c: WalletCard) => Boolean(productById(c.productId) || c.customRates);
const acceptedBy = (merchant: Merchant | null, c: WalletCard) =>
  !merchant?.accepts || (c.network !== null && merchant.accepts.includes(c.network));

/** Everything owed on every card, including turned-off ones. A credit on one card doesn't pay off another. */
export const owedOn = (cards: WalletCard[]): number => cents(cards.reduce((sum, c) => sum + Math.max(0, c.balance), 0));

export interface Block { headline: string; reason: string; checking: number; owed: number; amount: number | null }

/**
 * Why no card is recommended, or null when checking covers what is already owed plus this purchase.
 * Uses the same numbers as the warning on Spending. An unknown checking balance can't be judged.
 */
export function checkingBlock(amount: number | null, intent: Purchase['intent'], cards: WalletCard[], s: Settings, now: Date): Block | null {
  if (s.checkingBalance === null) return null;
  const have = s.checkingBalance;
  const owed = owedOn(cards);
  const left = cents(have - owed);
  if (amount === null ? left > 0 : amount <= left) return null;
  const old = s.checkingStale || cards.some((c) => isStale(c, now)) ? ' Some balances are out of date, so refresh your bank in Wallet.' : '';
  const headline = intent === 'afford' ? "No. Your checking balance doesn't cover this." : "I can't recommend a card for this.";
  let why = `Your checking account balance is ${money(have)}`;
  if (owed > 0) {
    why += ` and you already owe ${money(owed)} on your cards`;
    why += left < 0 ? `, so you're ${money(-left)} over before buying anything.` : `, which leaves ${money(left)}.`;
  } else why += '.';
  if (amount !== null && left >= 0) why += ` This costs ${money(amount)}, so you'd be ${money(cents(amount - left))} short.`;
  return { headline, reason: why + old, checking: have, owed, amount };
}

/** For Spending: what is owed on the cards compared with the checking balance. */
export function owedWarning(owed: number, s: Settings): { headline: string; reason: string } | null {
  if (s.checkingBalance === null) return null;
  const have = s.checkingBalance;
  const old = s.checkingStale ? ' Your checking balance is out of date.' : '';
  if (cents(owed) > 0 && cents(owed) > have) {
    return { headline: "You owe more than your checking balance.", reason: `You owe ${money(cents(owed))} on your cards and have ${money(have)} in checking. You're ${money(cents(owed - have))} over.${old}` };
  }
  if (have < 0) return { headline: 'Your checking balance is below zero.', reason: `It is ${money(have)}.${old}` };
  return null;
}

export function rank(purchase: Purchase, cards: WalletCard[], txns: Txn[], now: Date): { results: CardResult[]; notes: string[] } {
  const notes = [...purchase.notes];
  const category = purchase.category ?? 'other';
  const amount = purchase.amount;
  const usable: WalletCard[] = [];
  for (const c of cards.filter((x) => x.active)) {
    if (!hasRules(c)) notes.push(`${c.name} was skipped because we don't know its rewards. Pick its card type in Wallet.`);
    else if (!acceptedBy(purchase.merchant, c)) notes.push(`${c.name} was skipped because ${purchase.merchant?.name} doesn't accept it.`);
    else if (amount !== null && c.creditLimit !== null && cents(c.balance + amount) > c.creditLimit) notes.push(`${c.name} was skipped because this would go over its limit.`);
    else usable.push(c);
  }
  const key = (r: CardResult) => r.totalValue ?? r.rate;
  const ranked = usable
    .map((card) => ({ card, result: evaluateCard(card, { merchant: purchase.merchant, category, amount }, txns, now) }))
    .sort((a, b) => key(b.result) - key(a.result) || util(a.card) - util(b.card));

  for (const c of usable) {
    const missed = productById(c.productId)?.credits.find((k) => purchase.merchant && k.merchants.includes(purchase.merchant.id) && !c.enrolledCredits.includes(k.id));
    if (missed) notes.push(`${c.name} has a ${missed.title} here. Turn it on in Wallet if you've enrolled.`);
  }
  if (ranked.some(({ card }) => isStale(card, now))) notes.push('Some bank balances are out of date. Refresh them in Wallet.');
  if (ranked.length > 1 && key(ranked[0].result) === key(ranked[1].result)) notes.push('The top cards tie, so this picks the one with the lower share of its limit used.');
  return { results: ranked.map((r) => r.result), notes };
}

export type Verdict = 'safe' | 'pay_early' | 'not_safe' | 'need_info';
export interface SafeSpend {
  verdict: Verdict;
  cardId: string | null;
  cardName: string | null;
  headline: string;
  reason: string;
  amount: number;
  creditLimit: number | null;
  last4: string | null;
  balanceBefore: number | null;
  balanceAfter: number | null;
  utilBefore: number | null;
  utilAfter: number | null;
  payEarly: number;
  payBy: string | null;
  checkingBefore: number | null;
  /** Checking after paying for this purchase only. */
  checkingAfter: number | null;
  /** Checking after paying `payEarly` instead. */
  checkingAfterPayEarly: number | null;
  buffer: number;
}

function checkOne(card: WalletCard, amount: number, s: Settings, now: Date): SafeSpend {
  const after = cents(card.balance + amount);
  const limit = card.creditLimit;
  const pct = (b: number) => (limit ? Math.max(0, Math.round((b / limit) * 1000) / 10) : null);
  const payEarly = limit ? Math.max(0, cents(after - limit * 0.1)) : 0;
  // The user must be able to cover the purchase, and separately the early payment.
  const left = (paid: number) => (s.checkingBalance === null ? null : cents(s.checkingBalance - paid));
  const checkingAfter = left(amount);
  const afterPayEarly = left(payEarly);
  const out = (verdict: Verdict, headline: string, reason: string): SafeSpend => ({
    verdict, headline, reason, cardId: card.id, cardName: card.name, amount, creditLimit: limit,
    last4: card.last4, balanceBefore: card.balance, balanceAfter: after,
    utilBefore: pct(card.balance), utilAfter: pct(after), payEarly,
    payBy: payEarly > 0 && card.statementDay ? iso(nextStatementDate(card.statementDay, now)) : null,
    checkingBefore: s.checkingBalance, checkingAfter, checkingAfterPayEarly: afterPayEarly, buffer: s.emergencyBuffer,
  });
  if (isStale(card, now)) return out('need_info', `I can't say yet. Your ${card.name} balance is out of date.`, 'Refresh the bank connection in Wallet, then ask again.');
  if (s.checkingStale) return out('need_info', "I can't say yet. Your checking balance is out of date.", 'Refresh the bank connection in Wallet, then ask again.');
  if (limit !== null && after > limit) return out('not_safe', `No. It would go ${money(cents(after - limit))} over your ${card.name} limit.`, `Your ${money(card.balance)} balance plus ${money(amount)} is more than your ${money(limit)} limit.`);
  if (s.checkingBalance !== null && s.checkingBalance < s.emergencyBuffer) return out('not_safe', `No. Your checking balance is already below your ${money(s.emergencyBuffer)} cushion.`, `Your checking account balance is ${money(s.checkingBalance)}. Paying for this would leave ${money(cents(s.checkingBalance - amount))}.`);
  if (checkingAfter !== null && checkingAfter < s.emergencyBuffer) return out('not_safe', `No. It would eat into your ${money(s.emergencyBuffer)} cushion.`, `Paying for this would leave ${money(checkingAfter)} in checking.`);
  if (afterPayEarly !== null && afterPayEarly < s.emergencyBuffer) return out('not_safe', `No. You already owe too much on your ${card.name}.`, `Your balance would be ${money(after)}. Paying it down to 10% of your limit takes ${money(payEarly)}, which would leave ${money(afterPayEarly)} in checking. Your cushion is ${money(s.emergencyBuffer)}.`);
  if (checkingAfter === null) return out('need_info', "I can't say yet. I don't know your checking balance.", 'Add it in Wallet, then ask again.');
  if (limit === null) return out('need_info', `I can't say yet. I don't know your ${card.name} limit.`, 'Add the limit in Wallet, then ask again.');
  if (payEarly > 0) return out('pay_early', `Yes, if you pay ${money(payEarly)} before your statement closes.`, 'That keeps your reported balance at 10% of your limit or less.');
  return out('safe', 'Yes, this is safe to buy.', 'Your reported balance stays at 10% of your limit or less.');
}

const GENERIC = new Set(['card', 'american', 'express', 'capital', 'chase', 'citi', 'cash', 'wells', 'fargo', 'credit', 'bank']);
const VERDICT_ORDER: Verdict[] = ['safe', 'pay_early', 'need_info', 'not_safe'];

export function safeSpend(purchase: Purchase, prompt: string, cards: WalletCard[], txns: Txn[], settings: Settings, now: Date): SafeSpend {
  const amount = purchase.amount ?? 0;
  const none = (headline: string, reason: string): SafeSpend => ({
    verdict: 'need_info', cardId: null, cardName: null, headline, reason, amount, creditLimit: null, last4: null, balanceBefore: null, balanceAfter: null, utilBefore: null, utilAfter: null,
    payEarly: 0, payBy: null, checkingBefore: settings.checkingBalance, checkingAfter: null, checkingAfterPayEarly: null, buffer: settings.emergencyBuffer,
  });
  let pool = cards.filter((c) => c.active && acceptedBy(purchase.merchant, c));
  if (!pool.length) return none('No card in your wallet works here.', 'Add or turn on a card in Wallet.');

  const typed = new Set(prompt.toLowerCase().split(/\W+/));
  const named = pool.filter((c) => c.name.toLowerCase().split(/\W+/).some((w) => w.length > 3 && !GENERIC.has(w) && typed.has(w)));
  if (named.length) pool = named;
  if (purchase.statedLimit !== null) {
    pool = pool.filter((c) => c.creditLimit === purchase.statedLimit);
    if (!pool.length) return none(`No card in your wallet has a ${money(purchase.statedLimit)} limit.`, 'Add that card in Wallet, or ask again without the limit.');
  }
  const value = (c: WalletCard) => (purchase.category && hasRules(c)
    ? evaluateCard(c, { merchant: purchase.merchant, category: purchase.category, amount }, txns, now).totalValue ?? 0
    : 0);
  return pool
    .map((c) => ({ c, r: checkOne(c, amount, settings, now) }))
    .sort((a, b) => VERDICT_ORDER.indexOf(a.r.verdict) - VERDICT_ORDER.indexOf(b.r.verdict) || value(b.c) - value(a.c) || util(a.c) - util(b.c))[0].r;
}
