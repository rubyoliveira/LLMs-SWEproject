import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { matchProduct } from '../src/engine/catalog.ts';
import { plaidSandbox } from './fakePlaid.ts';
import { NOW, startServer } from './helpers.ts';

describe('Bank linking (stand-in for Plaid)', () => {
  let p: ReturnType<typeof plaidSandbox>;
  let s: Awaited<ReturnType<typeof startServer>>;
  let me: Awaited<ReturnType<typeof s.signup>>;
  let clock: Date;
  beforeEach(async () => {
    p = plaidSandbox();
    clock = NOW;
    s = await startServer({ ...p.options, now: () => clock, purchaseWaitMs: 0 });
    me = await s.signup('tester');
  });
  afterEach(() => s.stop());
  const link = async () => (await me('POST', '/api/plaid/exchange', { publicToken: 'good', institution: 'Test Bank' })).data;
  const refresh = async (id: string) => (await me('POST', `/api/plaid/refresh/${id}`, {})).data;

  it('recognises both Plaid test cards and says their rewards are made up', async () => {
    p.control.accounts.push({ account_id: 'c2', type: 'credit', subtype: 'credit card', name: 'Plaid Business Credit Card', official_name: 'Plaid Platinum Small Business Credit Card', mask: '9999', balances: { available: 4980, current: 5020, limit: 10000 } });
    const st = await link();
    expect(st.cards.map((c: any) => [c.productId, c.last4, c.balance, c.creditLimit])).toEqual([['plaid-diamond', '3333', 410, 2000], ['plaid-platinum-business', '9999', 5020, 10000]]);
    expect((await me('POST', '/api/ask', { prompt: 'Chipotle $18' })).data.kind).toBe('blocked'); // owes more than is in checking
    await me('PUT', '/api/settings', { checkingBalance: 20000, emergencyBuffer: 200 });
    for (const [prompt, top, back] of [['Chipotle $18', 'plaid-diamond', 0.36], ['Shell gas $40', 'plaid-platinum-business', 0.8]] as const) {
      const a = (await me('POST', '/api/ask', { prompt })).data;
      const card = st.cards.find((c: any) => c.productId === top);
      expect([a.results[0].cardId, a.results[0].totalValue]).toEqual([card.id, back]);
      expect(a.results[0].reason).toContain('made-up rate');
      expect(a.results[0].sourceUrl).toBeNull();
    }
  });
  it("a card linked before it was recognised is upgraded on refresh, but the user's own rates are kept", async () => {
    const real = p.control.accounts[0].official_name;
    p.control.accounts[0].official_name = 'Mystery Card';
    const st = await link();
    expect(st.cards[0].productId).toBeNull();
    p.control.accounts[0].official_name = real;
    const up = (await refresh(st.banks[0].id)).cards[0];
    expect([up.productId, up.name]).toEqual(['plaid-diamond', 'Plaid Diamond (test card)']);
    await me('PUT', `/api/cards/${up.id}`, { name: 'Mine', customRates: { base: 5, rates: {} }, creditLimit: 2000 });
    const c = (await refresh(st.banks[0].id)).cards[0];
    expect([c.productId, c.name, c.customRates.base]).toEqual([null, 'Mine', 5]);
  });
  const tx = (id: string, amount: number, name: string, primary: string, detailed: string, extra: object = {}) =>
    ({ transaction_id: id, account_id: 'c1', amount, name, merchant_name: name, date: '2026-11-20', iso_currency_code: 'USD', personal_finance_category: { primary, detailed, confidence_level: 'VERY_HIGH' }, ...extra });
  const TX = () => [
    tx('1', 500, 'KFC', 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_FAST_FOOD'),
    tx('2', 500, 'Tectra Inc', 'RENT_AND_UTILITIES', 'RENT_AND_UTILITIES_INTERNET_AND_CABLE', { personal_finance_category: { primary: 'RENT_AND_UTILITIES', detailed: 'RENT_AND_UTILITIES_INTERNET_AND_CABLE', confidence_level: 'LOW' } }),
    tx('3', 2078.5, 'AUTOMATIC PAYMENT - THANK', 'LOAN_PAYMENTS', 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT'),
    tx('4', -20, 'Some Diner', 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_RESTAURANT'),
    tx('5', 89, 'From checking', 'GENERAL_MERCHANDISE', 'GENERAL_MERCHANDISE_OTHER', { account_id: 'd1' }),
  ];
  const brief = (st: any) => st.txns.map((t: any) => [t.merchant, t.category, t.amount, t.rewardValue]).sort();
  it('imports card purchases with rewards, without card payments or checking activity', async () => {
    p.control.transactions = TX();
    const st = await link();
    expect(st.cards[0].payments).toEqual([{ date: '2026-11-20', amount: 2078.5 }]);
    const want = [['KFC', 'dining', 500, 10], ['Some Diner', 'dining', -20, -0.4], ['Tectra Inc', 'other', 500, 5]];
    expect(brief(st)).toEqual(want);
    expect(brief(await refresh(st.banks[0].id))).toEqual(want); // refreshing does not duplicate
    p.control.transactions = p.control.transactions.slice(1); // the bank withdrew one
    expect(brief(await refresh(st.banks[0].id))).toEqual(want.slice(1));
  });
  it('a purchase already saved in the app is not counted twice', async () => {
    const st = await link();
    await me('POST', '/api/purchases', { cardId: st.cards[0].id, amount: 18, category: 'dining', merchantId: 'chipotle' });
    p.control.transactions = [tx('a', 18, 'Chipotle', 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_FAST_FOOD', { date: '2026-12-01' }), tx('b', 18, 'Chipotle', 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_FAST_FOOD', { date: '2026-12-01' })];
    clock = new Date(2026, 11, 2, 12);
    expect((await refresh(st.banks[0].id)).txns).toHaveLength(2); // two bank purchases, one of them already saved
  });
  it('unknown card: no reward is made up, and choosing the card fills it in', async () => {
    p.control.accounts[0].official_name = 'Mystery Card';
    p.control.transactions = [TX()[0]];
    const st = await link();
    expect(st.txns[0].rewardValue).toBeNull();
    const r = (await me('PUT', `/api/cards/${st.cards[0].id}`, { productId: 'citi-double-cash' })).data;
    expect([r.txns[0].rewardValue, r.txns[0].cardName]).toEqual([10, 'Citi Double Cash']);
  });
  it('purchases not ready or failing: balances still work and the app says so', async () => {
    p.control.fail = { path: '/transactions/get', code: 'PRODUCT_NOT_READY' };
    const st = await link();
    expect([st.failed, st.cards.length, st.message]).toEqual([false, 1, expect.stringContaining('still loading')]);
    p.control.fail = { path: '/transactions/get', code: 'INTERNAL_SERVER_ERROR' };
    const r = await refresh(st.banks[0].id);
    expect([r.cards[0].stale, r.message]).toEqual([false, expect.stringContaining("couldn't be loaded")]);
  });
  it('a failed purchase refresh keeps the old purchases; other users never see them; disconnecting removes them', async () => {
    p.control.transactions = TX();
    const st = await link();
    p.control.fail = { path: '/transactions/get', network: true };
    expect((await refresh(st.banks[0].id)).txns).toHaveLength(3);
    const other = await s.signup('other');
    expect((await other('GET', '/api/state')).data.txns).toEqual([]);
    expect((await me('DELETE', `/api/purchases/${st.txns[0].id}`)).status).toBe(400);
    p.control.fail = null;
    expect((await me('DELETE', `/api/plaid/${st.banks[0].id}`)).data.txns).toEqual([]);
  });
  it('refreshes by itself once the balance is 6 hours old, and not before', async () => {
    const st = await link();
    expect(st.settings.checkingFrom.bank).toBe('Test Bank');
    p.control.accounts[1].balances.available = 750;
    p.control.accounts[0].balances.current = 600;
    const auto = async () => (await me('POST', '/api/plaid/auto', {})).data;
    expect([(await auto()).refreshed, (await auto()).settings.checkingBalance]).toEqual([0, 100]);
    clock = new Date(NOW.getTime() + 7 * 3600_000);
    const r = await auto();
    expect([r.refreshed, r.settings.checkingBalance, r.cards[0].balance]).toEqual([1, 750, 600]);
    expect((await auto()).refreshed).toBe(0);
  });
  it('refreshing by itself never replaces a checking balance the user typed', async () => {
    await link();
    await me('PUT', '/api/settings', { checkingBalance: 1000, emergencyBuffer: 200 });
    clock = new Date(NOW.getTime() + 7 * 3600_000);
    const r = (await me('POST', '/api/plaid/auto', {})).data;
    expect([r.refreshed, r.settings.checkingBalance, r.settings.checkingFrom]).toEqual([1, 1000, undefined]);
  });
  it('refreshing by itself: a failing bank is not retried over and over, an expired login is left alone', async () => {
    await link();
    clock = new Date(NOW.getTime() + 7 * 3600_000);
    p.control.fail = { path: '/accounts/balance/get', code: 'INSTITUTION_DOWN' };
    const auto = async () => (await me('POST', '/api/plaid/auto', {})).data;
    expect([(await auto()).refreshed, (await auto()).refreshed]).toEqual([1, 0]);
    clock = new Date(NOW.getTime() + 14 * 3600_000);
    p.control.fail = { path: '/accounts/balance/get', code: 'ITEM_LOGIN_REQUIRED' };
    expect((await auto()).banks[0].status).toBe('reconnect');
    clock = new Date(NOW.getTime() + 21 * 3600_000);
    expect((await auto()).refreshed).toBe(0);
    const other = await s.signup('other');
    expect((await other('POST', '/api/plaid/auto', {})).data.refreshed).toBe(0);
  });
  it('links real balances and does not guess the rewards', async () => {
    p.control.accounts[0].official_name = 'Mystery Card';
    const st = await link();
    const c = st.cards[0];
    expect(st.cards).toHaveLength(1);
    expect([c.balance, c.creditLimit, c.last4, c.statementDay, c.productId, c.stale]).toEqual([410, 2000, '3333', 12, null, false]);
    expect(st.settings.checkingBalance).toBe(100);
    expect((await me('POST', '/api/ask', { prompt: 'Chipotle $18' })).data.kind).toBe('blocked'); // owes more than is in checking
    await me('PUT', '/api/settings', { checkingBalance: 20000, emergencyBuffer: 200 });
    const a = (await me('POST', '/api/ask', { prompt: 'Chipotle $18' })).data;
    expect([a.kind, a.notes[0]]).toEqual(['no_cards', expect.stringContaining("don't know its rewards")]);
  });
  it('keeps the card type the user picked after a refresh', async () => {
    const st = await link();
    await me('PUT', `/api/cards/${st.cards[0].id}`, { productId: 'citi-double-cash', balance: 1, creditLimit: 99999 });
    p.control.accounts[0].balances.current = 600;
    const c = (await refresh(st.banks[0].id)).cards[0];
    expect([c.productId, c.balance, c.creditLimit]).toEqual(['citi-double-cash', 600, 2000]);
  });
  it('a missing limit stays unknown instead of becoming $5,000', async () => {
    p.control.accounts[0].balances.limit = null;
    expect((await link()).cards[0].creditLimit).toBeNull();
  });
  it('the access token is never sent to the browser and is encrypted on disk', async () => {
    const st = await link();
    expect(JSON.stringify(st)).not.toContain('access-secret-1');
    expect(s.store.rawToken(st.banks[0].id)).not.toContain('access-secret-1');
  });
  it('expired bank login: asks to reconnect, keeps old balance, marks it out of date', async () => {
    p.control.accounts[1].balances.available = 5000;
    const st = await link();
    p.control.fail = { path: '/accounts/balance/get', code: 'ITEM_LOGIN_REQUIRED' };
    const r = await refresh(st.banks[0].id);
    expect([r.failed, r.banks[0].status, r.cards[0].balance, r.cards[0].stale]).toEqual([true, 'reconnect', 410, true]);
    const a = (await me('POST', '/api/ask', { prompt: 'Can I afford $20 shoes?' })).data;
    expect(a.safe.verdict).toBe('need_info');
    await me('POST', '/api/plaid/link-token', { bankId: st.banks[0].id });
    const lt = p.calls.filter((c) => c.path === '/link/token/create').at(-1)!;
    expect([lt.body.access_token, lt.body.products]).toEqual(['access-secret-1', undefined]);
    p.control.fail = null;
    const fixed = await refresh(st.banks[0].id);
    expect([fixed.banks[0].status, fixed.cards[0].stale]).toEqual(['ok', false]);
  });
  for (const fail of [{ path: '/accounts/balance/get', code: 'INSTITUTION_DOWN' }, { path: '/accounts/balance/get', code: 'RATE_LIMIT_EXCEEDED' }, { path: '/accounts/balance/get', network: true as const }]) {
    it(`refresh failure ${'code' in fail ? fail.code : 'network down'}: says so, never claims success`, async () => {
      const st = await link();
      p.control.fail = fail;
      const r = await refresh(st.banks[0].id);
      expect([r.failed, r.banks[0].status, r.cards[0].stale]).toEqual([true, 'error', true]);
      expect(r.message).not.toContain('raw plaid text');
    });
  }
  it('balance fetch fails right after linking: connection is kept for a retry', async () => {
    p.control.fail = { path: '/accounts/balance/get', code: 'INSTITUTION_NOT_RESPONDING' };
    const st = await link();
    expect([st.failed, st.banks.length, st.cards.length]).toEqual([true, 1, 0]);
    p.control.fail = null;
    expect((await refresh(st.banks[0].id)).cards).toHaveLength(1);
  });
  it('a typed-in card is not called safe on an out-of-date linked checking balance', async () => {
    p.control.accounts[1].balances.available = 5000;
    const st = await link();
    await me('PATCH', `/api/cards/${st.cards[0].id}/active`, { active: false });
    await me('POST', '/api/cards', { productId: 'citi-double-cash', balance: 0, creditLimit: 5000 });
    const ask = async () => (await me('POST', '/api/ask', { prompt: 'Can I afford $20 shoes?' })).data.safe.verdict;
    expect(await ask()).toBe('safe');
    p.control.fail = { path: '/accounts/balance/get', code: 'INSTITUTION_DOWN' };
    await refresh(st.banks[0].id);
    expect(await ask()).toBe('need_info');
  });
  it('balances older than a day are out of date', async () => {
    await link();
    clock = new Date(NOW.getTime() + 25 * 3600_000);
    expect((await me('GET', '/api/state')).data.cards[0].stale).toBe(true);
  });
  it('bank sends no balance: last good one is kept and marked', async () => {
    const st = await link();
    p.control.accounts[0].balances.current = null;
    const c = (await refresh(st.banks[0].id)).cards[0];
    expect([c.balance, c.stale]).toEqual([410, true]);
  });
  it('bad public token, bank with no credit cards, no statement data', async () => {
    expect((await me('POST', '/api/plaid/exchange', { publicToken: 'bad' })).status).toBe(502);
    p.control.accounts = [p.control.accounts[1]];
    p.control.fail = { path: '/liabilities/get', code: 'PRODUCTS_NOT_SUPPORTED' };
    expect((await link()).message).toContain('no credit cards');
  });
  it('linking the same bank twice does not duplicate cards', async () => {
    await link();
    p.control.accounts[0].account_id = 'c1-again';
    const st = await link().then(async () => (await me('GET', '/api/state')).data);
    expect([st.cards.length, st.banks.length]).toEqual([1, 1]);
  });
  it('disconnecting removes the cards and tells Plaid', async () => {
    const st = await link();
    const r = (await me('DELETE', `/api/plaid/${st.banks[0].id}`)).data;
    expect([r.cards, r.banks]).toEqual([[], []]);
    expect(p.calls.at(-1)!.path).toBe('/item/remove');
  });
  it('no keys: bank linking is simply off', async () => {
    const off = await startServer();
    const b = await off.signup('tester');
    expect((await b('GET', '/api/state')).data.plaid).toBeNull();
    expect((await b('POST', '/api/plaid/link-token', {})).status).toBe(503);
    off.stop();
  });
  it('card names map only when certain', () => {
    expect(matchProduct('Gold Card', 'American Express')).toBe('amex-gold');
    expect(matchProduct('Delta SkyMiles Gold', 'American Express')).toBeNull();
    expect(matchProduct('Gold Visa', 'Some Bank')).toBeNull();
    for (const [name, bank, id] of [
      ['Platinum Card', 'American Express', 'amex-platinum'], ['Blue Cash Everyday', 'American Express', 'amex-blue-cash-everyday'],
      ['Blue Cash Preferred Card', 'American Express', 'amex-blue-cash-preferred'], ['Chase Sapphire Reserve', 'Chase', 'chase-sapphire-reserve'],
      ['Chase Freedom Flex', 'Chase', 'chase-freedom-flex'], ['Robinhood Gold Card', 'Robinhood', 'robinhood-gold'],
      ['Venture X Rewards', 'Capital One', 'capital-one-venture-x'], ['Venture Rewards', 'Capital One', 'capital-one-venture'],
      ['Quicksilver Rewards', 'Capital One', 'capital-one-quicksilver'], ['Autograph Card', 'Wells Fargo', 'wells-fargo-autograph'],
      ['Citi Strata Premier Card', 'Citi', 'citi-strata-premier'], ['Discover it Cash Back', 'Discover', 'discover-it'],
    ]) expect([name, matchProduct(name, bank)]).toEqual([name, id]);
    // Similar names that are different cards: never guessed.
    for (const [name, bank] of [['Delta SkyMiles Platinum', 'American Express'], ['Business Platinum Card', 'American Express'], ['VentureOne Rewards', 'Capital One'],
      ['QuicksilverOne Rewards', 'Capital One'], ['Autograph Journey Card', 'Wells Fargo'], ['Discover it Chrome', 'Discover'], ['Platinum Visa', 'Some Bank'],
      ['Sapphire Reserve for Business', 'Chase'], ['Venture X Business', 'Capital One']]) expect([name, matchProduct(name, bank)]).toEqual([name, null]);
    expect(matchProduct('Plaid Platinum Small Business Credit Card', 'Tartan Bank')).toBe('plaid-platinum-business');
  });
});
