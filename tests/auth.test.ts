import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from './helpers.ts';
import { plaidSandbox } from './fakePlaid.ts';

describe('Login and user isolation', () => {
  let s: Awaited<ReturnType<typeof startServer>>;
  let alice: Awaited<ReturnType<typeof s.signup>>;
  let bob: typeof alice;
  let aliceCard: string;
  let aliceTxn: string;
  let aliceBank: string;
  beforeAll(async () => {
    s = await startServer(plaidSandbox().options);
    alice = await s.signup('alice');
    bob = await s.signup('bob');
    const st = (await alice('POST', '/api/cards', { productId: 'amex-gold', balance: 500, creditLimit: 9000, last4: '1111' })).data;
    aliceCard = st.cards[0].id;
    aliceTxn = (await alice('POST', '/api/purchases', { cardId: aliceCard, amount: 20, category: 'dining' })).data.txns[0].id;
    aliceBank = (await alice('POST', '/api/plaid/exchange', { publicToken: 'good', institution: 'Test Bank' })).data.banks[0].id;
    await alice('PUT', '/api/settings', { checkingBalance: 1234, emergencyBuffer: 99 });
  });
  afterAll(() => s.stop());

  it('every data route needs a login', async () => {
    const anon = s.browser();
    for (const [m, p] of [['GET', '/state'], ['GET', '/catalog'], ['PUT', '/settings'], ['POST', '/cards'], ['PUT', '/cards/x'], ['PATCH', '/cards/x/active'], ['DELETE', '/cards/x'], ['POST', '/ask'], ['POST', '/purchases'], ['DELETE', '/purchases/x'], ['POST', '/plaid/link-token'], ['POST', '/plaid/exchange'], ['POST', '/plaid/refresh/x'], ['DELETE', '/plaid/x'], ['DELETE', '/account'], ['GET', '/anything']] as const) {
      expect([m, p, (await anon(m, `/api${p}`, m === 'GET' ? undefined : {})).status]).toEqual([m, p, 401]);
    }
  });
  it("Bob's wallet is empty and shows none of Alice's data", async () => {
    const st = (await bob('GET', '/api/state')).data;
    expect([st.cards, st.txns, st.banks, st.settings.checkingBalance]).toEqual([[], [], [], null]);
  });
  it("Bob can't read, change or delete Alice's things by id", async () => {
    expect((await bob('PUT', `/api/cards/${aliceCard}`, { productId: 'citi-double-cash' })).status).toBe(404);
    expect((await bob('PATCH', `/api/cards/${aliceCard}/active`, { active: false })).status).toBe(404);
    expect((await bob('DELETE', `/api/cards/${aliceCard}`)).status).toBe(404);
    expect((await bob('POST', '/api/purchases', { cardId: aliceCard, amount: 5, category: 'dining' })).status).toBe(400);
    expect((await bob('DELETE', `/api/purchases/${aliceTxn}`)).status).toBe(404);
    expect((await bob('POST', `/api/plaid/refresh/${aliceBank}`, {})).status).toBe(404);
    expect((await bob('POST', '/api/plaid/link-token', { bankId: aliceBank })).status).toBe(404);
    expect((await bob('DELETE', `/api/plaid/${aliceBank}`)).status).toBe(404);
    const st = (await alice('GET', '/api/state')).data;
    expect([st.cards.find((c: any) => c.id === aliceCard).active, st.txns.length, st.banks.length]).toEqual([true, 1, 1]);
  });
  it("cards sent by the browser are ignored when answering", async () => {
    const a = (await bob('POST', '/api/ask', { prompt: 'Chipotle $18', userCards: [{ id: aliceCard, name: 'X' }], userId: 'alice' })).data;
    expect(a.kind).toBe('no_cards');
  });
  it('two users can link the same bank account without seeing each other', async () => {
    await bob('POST', '/api/plaid/exchange', { publicToken: 'good', institution: 'Test Bank' });
    const mine = (await bob('GET', '/api/state')).data.cards;
    await bob('PATCH', `/api/cards/${mine[0].id}/active`, { active: false });
    expect((await alice('GET', '/api/state')).data.cards.find((c: any) => c.id === mine[0].id).active).toBe(true);
  });
  it('demo accounts are separate from each other', async () => {
    const d1 = s.browser(), d2 = s.browser();
    await d1('POST', '/api/auth/demo', {});
    await d2('POST', '/api/auth/demo', {});
    await d1('DELETE', '/api/cards/sample-amex-gold');
    expect((await d2('GET', '/api/state')).data.cards).toHaveLength(3);
  });

  it('cookie is httpOnly and sameSite', async () => {
    const r = await s.browser()('POST', '/api/auth/login', { username: 'alice', password: 'correct-horse-1' });
    expect(r.setCookie).toMatch(/HttpOnly/i);
    expect(r.setCookie).toMatch(/SameSite=Strict/i);
  });
  it('wrong password, unknown user and forged cookie all fail', async () => {
    const b = s.browser();
    const wrong = await b('POST', '/api/auth/login', { username: 'alice', password: 'nope-nope-nope' });
    const unknown = await b('POST', '/api/auth/login', { username: 'nobody', password: 'nope-nope-nope' });
    expect([wrong.status, unknown.status, wrong.data.error === unknown.data.error]).toEqual([401, 401, true]);
    expect((await b('GET', '/api/state', undefined, { Cookie: 'rr_session=abc' })).status).toBe(401);
  });
  it('logout ends the session on the server', async () => {
    const c = await s.signup('carol');
    const login = await c('POST', '/api/auth/login', { username: 'carol', password: 'correct-horse-1' });
    const stolen = login.setCookie!.split(';')[0];
    await c('POST', '/api/auth/logout', {});
    expect((await s.browser()('GET', '/api/state', undefined, { Cookie: stolen })).status).toBe(401);
  });
  it('blocks repeated guesses', async () => {
    const b = s.browser();
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await b('POST', '/api/auth/login', { username: 'bob', password: `guess-${i}-xx` })).status;
    expect(last).toBe(429);
  });
  it('a card needs a balance: blank is not treated as $0', async () => {
    expect((await bob('POST', '/api/cards', { productId: 'citi-double-cash' })).status).toBe(400);
  });
  it('signup rules', async () => {
    const b = s.browser();
    expect((await b('POST', '/api/auth/signup', { username: 'ALICE', password: 'long-enough-1' })).status).toBe(409);
    expect((await b('POST', '/api/auth/signup', { username: 'dave', password: 'short' })).status).toBe(400);
    expect((await b('POST', '/api/auth/signup', { username: { $ne: 1 }, password: ['x'] })).status).toBe(400);
  });
  it('requests from another website are blocked', async () => {
    expect((await alice('DELETE', '/api/account', undefined, { Origin: 'https://evil.example' })).status).toBe(403);
    expect((await alice('GET', '/api/state')).status).toBe(200);
  });
  it('old unsafe routes are gone', async () => {
    for (const p of ['/api/github/push', '/api/config/key', '/api/plaid/config']) expect((await alice('POST', p, { token: 'x' })).status).toBe(404);
  });
  it('rewards are recomputed on the server', async () => {
    const t = (await alice('POST', '/api/purchases', { cardId: aliceCard, amount: 10, category: 'dining', rewardValue: 9999 })).data.txns[0];
    expect(t.rewardValue).toBe(0.4);
  });
  it('deleting an account removes its data and bank link', async () => {
    const before = await alice('GET', '/api/state');
    expect(before.data.banks).toHaveLength(1);
    await alice('DELETE', '/api/account');
    expect((await alice('GET', '/api/state')).status).toBe(401);
    expect((await bob('GET', '/api/state')).status).toBe(200);
    expect(s.store.findLogin('alice')).toBeNull();
  });
});
