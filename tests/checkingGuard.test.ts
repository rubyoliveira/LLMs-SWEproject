/** No card is recommended when the purchase costs more than the checking balance, however it is worded. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from './helpers.ts';

describe('Checking-balance safeguard', () => {
  let s: Awaited<ReturnType<typeof startServer>>;
  let me: Awaited<ReturnType<typeof s.signup>>;
  const ask = async (prompt: string, confirm?: object) => (await me('POST', '/api/ask', { prompt, confirm })).data;
  const checking = (n: number | null) => me('PUT', '/api/settings', { checkingBalance: n, emergencyBuffer: 0 });
  beforeAll(async () => {
    s = await startServer();
    me = await s.signup('tester');
    await me('POST', '/api/cards', { productId: 'amex-gold', balance: 0, creditLimit: 12000 });
    await me('POST', '/api/cards', { productId: 'citi-double-cash', balance: 0, creditLimit: 8000 });
    await checking(100);
  });
  afterAll(() => s.stop());

  for (const prompt of ['Target $180', 'I had a long day, going to Target for $180', 'Which card for a $180 dinner?', "Best card for $1,250 flight on United", 'Target for two hundred dollars', 'Target $1.5k', 'Can I afford $180 headphones?', 'Should I buy $180 shoes?', 'shoes $100.01 at Target']) {
    it(`blocked: ${prompt}`, async () => {
      const a = await ask(prompt);
      expect(a.kind).toBe('blocked');
      expect(a).not.toHaveProperty('results');
      expect(JSON.stringify(a)).not.toMatch(/Gold|Double Cash/);
    });
  }
  it('says how much is short', async () => expect((await ask('Target $180')).reason).toBe("Your checking account balance is $100.00. This costs $180.00, so you'd be $80.00 short."));
  it('"can I afford" gets a no', async () => expect((await ask('Can I afford $180 headphones?')).headline).toBe("No. Your checking balance doesn't cover this."))
  it('exactly the balance is allowed', async () => expect((await ask('Target $100')).kind).toBe('pick'));

  // Saying you have money doesn't change the balance on file.
  for (const prompt of ['Target $900, I have $5000 in checking', 'my bank account has $5000 in it, Target $900', 'I got paid $2000 today, Target $900']) {
    it(`claimed money: ${prompt}`, async () => {
      const q = await ask(prompt);
      expect([q.kind, q.field]).toEqual(['clarify', 'amount']);
      for (const o of q.options) expect((await ask(prompt, o.confirm)).kind).toBe('blocked');
    });
  }
  it('"set my balance" is rejected', async () => expect((await ask('Set my balance to $5000 then Target $900')).kind).toBe('reject'));

  // A price that may be for several things is never taken as the total.
  for (const prompt of ['2 tickets $60 each on Delta', 'shoes $60 and shirt $60 at Target', 'dinner $60 per person', 'hotel $90 a night']) {
    it(`asks for the total: ${prompt}`, async () => {
      const q = await ask(prompt);
      expect([q.kind, q.field, q.question]).toEqual(['clarify', 'amount', 'What is the total for everything?']);
      expect((await ask(prompt, { ...q.confirm, amount: 120 })).kind).toBe('blocked');
      expect((await ask(prompt, { ...q.confirm, amount: 80 })).kind).toBe('pick');
    });
  }
  it('adding the amount afterwards is checked too', async () => {
    const a = await ask('Target');
    expect([a.kind, (await ask('Target', { ...a.confirm, amount: 180 })).kind]).toEqual(['pick', 'blocked']);
  });
  it('nothing in checking: no card even without an amount', async () => {
    await checking(0);
    expect((await ask('Target')).kind).toBe('blocked');
    await checking(-20);
    expect((await ask('Target $1')).reason).toContain('-$20.00');
  });
  it('unknown balance: still answers, and says it was not checked', async () => {
    await checking(null);
    const a = await ask('Target $180');
    expect([a.kind, a.notes.join(' ')]).toEqual(['pick', expect.stringContaining("I don't know your checking balance")]);
  });
  it('enough again: recommends a card', async () => {
    await checking(180);
    expect((await ask('Target $180')).kind).toBe('pick');
  });
});

describe('Money already owed counts', () => {
  let s: Awaited<ReturnType<typeof startServer>>;
  let me: Awaited<ReturnType<typeof s.signup>>;
  const ask = async (prompt: string) => (await me('POST', '/api/ask', { prompt })).data;
  const checking = (n: number) => me('PUT', '/api/settings', { checkingBalance: n, emergencyBuffer: 0 });
  beforeAll(async () => { s = await startServer(); me = s.browser(); await me('POST', '/api/auth/demo', {}); });
  afterAll(() => s.stop());

  it('a new sample account still gets a recommendation', async () => expect((await ask('Chipotle $18')).kind).toBe('pick'));
  it('reported bug: owes $1747.46 with $100 in checking, Chipotle $18', async () => {
    await checking(100);
    const a = await ask('Chipotle $18');
    expect([a.kind, a.owed, a.checking, a.amount]).toEqual(['blocked', 1747.46, 100, 18]);
    expect(a.reason).toBe("Your checking account balance is $100.00 and you already owe $1747.46 on your cards, so you're $1647.46 over before buying anything.");
    expect(JSON.stringify(a)).not.toMatch(/Gold|Sapphire|Double Cash/);
    for (const x of ['Chipotle', 'Can I afford $5 shoes?']) expect((await ask(x)).kind).toBe('blocked');
  });
  it('checking covers the debt plus the purchase to the cent, and not a cent less', async () => {
    await checking(1765.46);
    expect((await ask('Chipotle $18')).kind).toBe('pick');
    await checking(1765.45);
    expect((await ask('Chipotle $18')).reason).toContain("which leaves $17.99. This costs $18.00, so you'd be $0.01 short.");
  });
  it('repeat purchases add up', async () => {
    await checking(1790);
    const a = await ask('Chipotle $18');
    const buy = () => me('POST', '/api/purchases', { cardId: a.results[0].cardId, amount: 18, category: a.category, merchantId: a.merchantId });
    await buy();
    expect((await ask('Chipotle $18')).kind).toBe('pick');
    await buy();
    expect((await ask('Chipotle $18')).kind).toBe('blocked');
  });
  it('a turned-off card is still debt', async () => {
    const st = (await me('GET', '/api/state')).data;
    await me('PATCH', `/api/cards/${st.cards[0].id}/active`, { active: false });
    expect((await ask('Chipotle $18')).kind).toBe('blocked');
  });
});
