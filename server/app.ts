import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { Store } from './db.ts';
import { checkPassword, currentUser, endSession, hashPassword, limiter, requireUser, startSession, type AuthedRequest } from './auth.ts';
import { PlaidError, plaidClient, type Fetch, type PlaidConfig } from './plaid.ts';
import type { Suggest } from './gemini.ts';
import { importPurchases, reprice } from './purchases.ts';
import { seedDemo } from './demo.ts';
import { CARD_PRODUCTS, productById } from '../src/engine/catalog.ts';
import { CATEGORY_LABEL, isCategory, type Category, type Network, type Settings, type WalletCard } from '../src/engine/types.ts';
import { categoryOptions, interpret, MAX_AMOUNT, type Confirmed } from '../src/engine/interpret.ts';
import { merchantById } from '../src/engine/merchants.ts';
import { checkingBlock, evaluateCard, rank, safeSpend } from '../src/engine/recommend.ts';
import { iso, isStale } from '../src/engine/dates.ts';

export interface AppOptions {
  store: Store;
  plaid?: PlaidConfig | null;
  plaidFetch?: Fetch;
  suggest?: Suggest | null;
  now?: () => Date;
  /** How long to wait for a newly linked bank's purchases. */
  purchaseWaitMs?: number;
}

const num = (x: unknown, min: number, max: number): number | null =>
  typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? Math.round(x * 100) / 100 : null;
const text = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
const NETWORKS: Network[] = ['amex', 'visa', 'mastercard', 'discover'];

class BadInput extends Error {}

/** Express 4 ignores rejected promises, so send them to the error handler. */
function catchAsync<T extends express.Router>(router: T): T {
  const r = router as any;
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    const original = r[method].bind(r);
    r[method] = (path: string, ...handlers: any[]) => original(path, ...handlers.map((h) =>
      (req: Request, res: Response, next: NextFunction) => void Promise.resolve(h(req, res, next)).catch(next)));
  }
  return router;
}

/** Build a card from a form. Throws on anything invalid rather than filling in a default. */
function cardFromBody(body: any, existing?: WalletCard): WalletCard {
  const linked = existing?.source === 'plaid';
  const product = body.productId == null ? null : productById(body.productId);
  if (body.productId != null && !product) throw new BadInput('Unknown card type.');
  let customRates: WalletCard['customRates'] = null;
  if (!product && body.customRates) {
    const base = num(body.customRates.base, 0, 20);
    if (base === null) throw new BadInput('Enter the base rate, like 1 or 1.5.');
    const rates: Partial<Record<Category, number>> = {};
    for (const [k, v] of Object.entries(body.customRates.rates ?? {})) {
      const r = num(v, 0, 20);
      if (!isCategory(k) || r === null) throw new BadInput('Rates must be between 0 and 20.');
      rates[k] = r;
    }
    customRates = { base, rates };
  }
  if (!product && !customRates) throw new BadInput('Pick a card, or enter its rates.');
  const name = product?.name ?? text(body.name, 60);
  if (!name) throw new BadInput('Enter a card name.');
  const last4 = body.last4 ? text(body.last4, 4) : null;
  if (last4 && !/^\d{4}$/.test(last4)) throw new BadInput('Last 4 digits must be 4 numbers.');
  const optional = (v: unknown, min: number, max: number, label: string) => {
    if (v === null || v === undefined || v === '') return null;
    const n = num(v, min, max);
    if (n === null) throw new BadInput(`${label} isn't valid.`);
    return n;
  };
  const statementDay = optional(body.statementDay, 1, 31, 'Statement day');
  if (statementDay !== null && !Number.isInteger(statementDay)) throw new BadInput("Statement day isn't valid.");
  const balance = optional(body.balance, -100000, 1000000, 'Balance');
  if (!linked && balance === null) throw new BadInput('Enter the card balance. Use 0 if you owe nothing.');
  const credits = product?.credits.map((c) => c.id) ?? [];
  return {
    id: existing?.id ?? crypto.randomUUID(),
    productId: product?.id ?? null, customRates, name,
    last4: linked ? existing!.last4 : last4,
    network: product?.network ?? (NETWORKS.includes(body.network) ? body.network : null),
    // The bank is the source of truth for linked cards.
    balance: linked ? existing!.balance : balance!,
    creditLimit: linked && existing!.creditLimit !== null ? existing!.creditLimit : optional(body.creditLimit, 1, 1000000, 'Limit'),
    statementDay,
    active: body.active !== false,
    enrolledCredits: Array.isArray(body.enrolledCredits) ? body.enrolledCredits.filter((c: unknown) => credits.includes(c as string)) : [],
    source: existing?.source ?? 'manual',
    plaidItemId: existing?.plaidItemId ?? null, lastSyncedAt: existing?.lastSyncedAt ?? null, syncError: existing?.syncError ?? null, payments: existing?.payments,
  };
}

function readConfirmed(x: any): Confirmed {
  const c: Confirmed = {};
  if (isCategory(x?.category)) c.category = x.category;
  if (merchantById(x?.merchantId)) c.merchantId = x.merchantId;
  const a = num(x?.amount, 0.01, MAX_AMOUNT);
  if (a !== null) c.amount = a;
  return c;
}

export function createApp({ store, plaid = null, plaidFetch, suggest = null, now = () => new Date(), purchaseWaitMs = 10000 }: AppOptions) {
  const app = express();
  const auth = catchAsync(express.Router());
  app.disable('x-powered-by');
  const client = plaid ? plaidClient(plaid, plaidFetch) : null;
  const logins = limiter(10, 15 * 60_000);
  const signups = limiter(30, 60 * 60_000);
  const asks = limiter(60, 60_000);

  app.get('/health', (_req, res) => void res.send('OK'));
  app.use('/api', express.json({ limit: '50kb' }));
  // Another website must not be able to act as a logged-in user.
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const origin = req.headers.origin;
    if (req.method !== 'GET' && origin) {
      let host = '';
      try { host = new URL(origin).host; } catch { /* treated as a mismatch */ }
      if (host !== req.headers.host) return void res.status(403).json({ error: 'Request blocked.' });
    }
    next();
  });

  // ---- login ----
  auth.post('/signup', async (req, res) => {
    const username = text(req.body?.username, 60);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!/^[A-Za-z0-9_.@+-]{3,60}$/.test(username)) return void res.status(400).json({ error: 'Username must be 3 or more letters or numbers.' });
    if (password.length < 8 || password.length > 200) return void res.status(400).json({ error: 'Password must be at least 8 characters.' });
    if (signups.blocked(req.ip ?? '')) return void res.status(429).json({ error: 'Too many new accounts. Try again later.' });
    signups.hit(req.ip ?? '');
    const hash = await hashPassword(password);
    if (username.toLowerCase().startsWith('demo-') || store.findLogin(username)) return void res.status(409).json({ error: 'That username is taken.' });
    const user = store.createUser(username, hash);
    startSession(store, req, res, user.id);
    res.json({ ok: true });
  });

  auth.post('/login', async (req, res) => {
    const username = text(req.body?.username, 60);
    const password = typeof req.body?.password === 'string' ? req.body.password.slice(0, 200) : '';
    const key = `${req.ip}|${username.toLowerCase()}`;
    if (logins.blocked(key)) return void res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' });
    const found = store.findLogin(username);
    if (!(await checkPassword(password, found?.passwordHash ?? null)) || !found) {
      logins.hit(key);
      return void res.status(401).json({ error: 'Wrong username or password.' });
    }
    logins.clear(key);
    startSession(store, req, res, found.id);
    res.json({ ok: true });
  });

  // A private throwaway account with sample cards. It has no password, so it can't be logged into again.
  auth.post('/demo', (req, res) => {
    if (signups.blocked(req.ip ?? '')) return void res.status(429).json({ error: 'Too many new accounts. Try again later.' });
    signups.hit(req.ip ?? '');
    const user = store.createUser(`demo-${crypto.randomBytes(5).toString('hex')}`, null, true);
    seedDemo(store, user.id, now());
    startSession(store, req, res, user.id);
    res.json({ ok: true });
  });

  auth.post('/logout', (req, res) => { endSession(store, req, res); res.json({ ok: true }); });

  auth.get('/me', (req, res) => {
    const u = currentUser(store, req);
    res.json({ user: u ? { username: u.username, isDemo: u.isDemo } : null });
  });

  app.use('/api/auth', auth);

  // ---- everything below needs a login ----
  const api = catchAsync(express.Router());
  api.use(requireUser(store));
  const uid = (req: Request) => (req as AuthedRequest).user.id;

  const settingsFor = (userId: string): Settings => {
    const src = store.checkingSource(userId);
    return { ...store.settings(userId), ...(src?.bank ? { checkingFrom: { bank: src.bank, at: src.at } } : {}), checkingStale: src !== null && (!src.ok || isStale({ source: 'plaid', lastSyncedAt: src.at }, now())) };
  };
  const snapshot = (userId: string) => ({
    cards: store.cards(userId).map((c) => ({ ...c, stale: isStale(c, now()) })),
    txns: store.txns(userId),
    settings: settingsFor(userId),
    banks: store.items(userId).map((i) => ({ id: i.id, institution: i.institution, status: i.status, error: i.error })),
    plaid: client ? plaid!.env : null,
    gemini: Boolean(suggest),
  });
  const send = (req: Request, res: Response, extra: object = {}) => void res.json({ ...snapshot(uid(req)), ...extra });

  api.get('/state', (req, res) => send(req, res));
  api.get('/catalog', (_req, res) => void res.json({ products: CARD_PRODUCTS }));

  api.put('/settings', (req, res) => {
    const b = req.body ?? {};
    const checking = b.checkingBalance === null ? null : num(b.checkingBalance, -1000000, 10000000);
    const buffer = num(b.emergencyBuffer, 0, 1000000);
    if ((b.checkingBalance !== null && checking === null) || buffer === null) throw new BadInput('Enter numbers for both amounts.');
    store.saveSettings(uid(req), { checkingBalance: checking, emergencyBuffer: buffer });
    send(req, res);
  });

  api.post('/cards', (req, res) => {
    store.saveCard(uid(req), cardFromBody(req.body ?? {}));
    send(req, res);
  });
  api.put('/cards/:id', (req, res) => {
    const card = store.card(uid(req), req.params.id);
    if (!card) return void res.status(404).json({ error: 'Card not found.' });
    store.saveCard(uid(req), cardFromBody(req.body ?? {}, card));
    reprice(store, uid(req));
    send(req, res);
  });
  api.patch('/cards/:id/active', (req, res) => {
    const card = store.card(uid(req), req.params.id);
    if (!card) return void res.status(404).json({ error: 'Card not found.' });
    store.saveCard(uid(req), { ...card, active: Boolean(req.body?.active) });
    send(req, res);
  });
  api.delete('/cards/:id', (req, res) => {
    if (!store.deleteCard(uid(req), req.params.id)) return void res.status(404).json({ error: 'Card not found.' });
    send(req, res);
  });

  // ---- the main question ----
  api.post('/ask', async (req, res) => {
    if (asks.blocked(uid(req))) return void res.status(429).json({ error: 'Slow down a little and try again.' });
    asks.hit(uid(req));
    const confirmed = readConfirmed(req.body?.confirm);
    const prompt = req.body?.prompt;
    const r = interpret(prompt, confirmed);
    if (r.status === 'reject') return void res.json({ kind: 'reject', message: r.message });
    if (r.status === 'clarify') return void res.json({ kind: 'clarify', field: r.field, question: r.question, options: r.options, confirm: confirmed });
    if (r.status === 'unknown') {
      const s = suggest ? await suggest(String(prompt)) : null;
      if (s) {
        return void res.json({
          kind: 'clarify', field: 'category', ai: true, confirm: confirmed,
          question: `Gemini thinks ${s.merchant} is ${CATEGORY_LABEL[s.category].toLowerCase()}. Is that right?`,
          options: categoryOptions(s.category, confirmed).map((o, i) => (i === 0 ? { ...o, label: `Yes, ${o.label.toLowerCase()}` } : o)),
        });
      }
      return void res.json({ kind: 'clarify', field: 'category', question: r.question, options: r.options, confirm: confirmed });
    }
    const cards = store.cards(uid(req));
    if (!cards.some((c) => c.active)) return void res.json({ kind: 'no_cards', message: 'Add a card in Wallet first.' });
    const txns = store.txns(uid(req));
    const settings = settingsFor(uid(req));
    // Both kinds of question: never recommend a card for something the user can't cover.
    const block = checkingBlock(r.amount, r.intent, cards, settings, now());
    if (block) return void res.json({ kind: 'blocked', ...block });
    if (r.intent === 'afford') {
      return void res.json({ kind: 'safe', safe: safeSpend(r, String(prompt), cards, txns, settings, now()), merchant: r.merchant?.name ?? null });
    }
    const { results, notes } = rank(r, cards, txns, now());
    if (settings.checkingBalance === null) notes.push("I didn't check if you can cover this, because I don't know your checking balance. Add it in Wallet.");
    else if (settings.checkingStale) notes.push('Your checking balance is out of date. Refresh it in Wallet.');
    if (!results.length) return void res.json({ kind: 'no_cards', message: 'None of your cards work for this purchase.', notes });
    res.json({
      kind: 'pick', merchant: r.merchant?.name ?? null, merchantId: r.merchant?.id ?? null,
      category: r.category, categoryLabel: CATEGORY_LABEL[r.category ?? 'other'], amount: r.amount, results, notes, confirm: confirmed,
    });
  });

  // Record a purchase. The server works the rewards out again; it never trusts numbers from the browser.
  api.post('/purchases', (req, res) => {
    const card = store.card(uid(req), text(req.body?.cardId, 100));
    const amount = num(req.body?.amount, 0.01, MAX_AMOUNT);
    const category = req.body?.category;
    if (!card || amount === null || !isCategory(category)) throw new BadInput("That purchase isn't valid.");
    const merchant = merchantById(req.body?.merchantId);
    const r = evaluateCard(card, { merchant, category, amount }, store.txns(uid(req)), now());
    store.addTxn(uid(req), {
      id: crypto.randomUUID(), merchant: merchant?.name ?? CATEGORY_LABEL[category], category, amount, date: iso(now()),
      cardId: card.id, cardName: card.name, rewardValue: r.rewardValue ?? 0, creditId: r.creditId, creditApplied: r.creditApplied,
    });
    // Linked balances come from the bank only.
    if (card.source !== 'plaid') store.saveCard(uid(req), { ...card, balance: Math.round((card.balance + amount) * 100) / 100 });
    send(req, res);
  });
  api.delete('/purchases/:id', (req, res) => {
    const t = store.txn(uid(req), req.params.id);
    if (!t) return void res.status(404).json({ error: 'Purchase not found.' });
    if (t.plaidItemId) throw new BadInput('This purchase comes from your bank, so it would come back.');
    store.deleteTxn(uid(req), t.id);
    const card = store.card(uid(req), t.cardId);
    if (card && card.source !== 'plaid') store.saveCard(uid(req), { ...card, balance: Math.round((card.balance - t.amount) * 100) / 100 });
    send(req, res);
  });

  // ---- bank linking ----
  const needPlaid = (res: Response) => {
    if (!client) res.status(503).json({ error: 'Bank linking is off. Add Plaid keys to .env and restart.' });
    return client;
  };
  /** Returns a message if purchases couldn't be loaded. Balances are still good in that case. */
  const syncPurchases = async (userId: string, itemRowId: string, accessToken: string): Promise<string> => {
    const day = (ago: number) => iso(new Date(now().getFullYear(), now().getMonth(), now().getDate() - ago));
    const giveUp = Date.now() + purchaseWaitMs;
    try {
      for (;;) {
        const raw = await client!.transactions(accessToken, day(90), day(0));
        if (raw) {
          // The bank may have been disconnected while we waited.
          if (store.item(userId, itemRowId)) importPurchases(store, userId, itemRowId, raw, day(90));
          return '';
        }
        if (Date.now() >= giveUp) return ' Purchases are still loading, so refresh again in a minute.';
        await new Promise((r) => setTimeout(r, 1500));
      }
    } catch (e: any) {
      console.warn('[plaid] purchases:', e?.code ?? e?.message);
      return " Purchases couldn't be loaded. Try again later.";
    }
  };
  const AUTO_REFRESH_HOURS = 6;
  const lastTry = new Map<string, number>(); // bank connection id -> time
  const sync = async (userId: string, itemRowId: string, auto = false) => {
    const item = store.item(userId, itemRowId)!;
    lastTry.set(itemRowId, now().getTime());
    try {
      const { cards, checking } = await client!.accounts(item.accessToken, item.institution, itemRowId, now());
      // The bank may have been disconnected while we waited.
      if (!store.item(userId, itemRowId)) return { count: 0, error: null as string | null, purchases: '' };
      const mine = store.cards(userId);
      for (const c of cards) {
        const old = mine.find((m) => m.id === c.id);
        const kept = old && { // keep what the user told us
          productId: old.productId ?? (old.customRates ? null : c.productId), customRates: old.customRates, network: old.network ?? c.network,
          name: old.productId || old.customRates ? old.name : c.name, active: old.active, enrolledCredits: old.enrolledCredits,
          statementDay: c.statementDay ?? old.statementDay, payments: old.payments, creditLimit: c.creditLimit ?? old.creditLimit,
          // If the bank sent no balance this time, keep the last good one; syncError marks it out of date.
          ...(c.syncError ? { balance: old.balance, lastSyncedAt: old.lastSyncedAt } : {}),
        };
        store.saveCard(userId, { ...c, ...kept });
      }
      for (const m of mine) {
        if (m.plaidItemId === itemRowId && !cards.some((c) => c.id === m.id)) store.saveCard(userId, { ...m, syncError: 'The bank no longer lists this card.' });
      }
      // An automatic refresh never replaces a checking balance the user typed or that another bank gave.
      if (checking !== null && (!auto || store.checkingSource(userId)?.item === itemRowId)) store.saveLinkedChecking(userId, checking, itemRowId, now().toISOString());
      store.setItemStatus(userId, itemRowId, 'ok', null);
      return { count: cards.length, error: null as string | null, purchases: await syncPurchases(userId, itemRowId, item.accessToken) };
    } catch (e) {
      const pe = e instanceof PlaidError ? e : new PlaidError('The bank connection failed. Try again later.', false, 'UNKNOWN');
      // Keep the last known balances, but mark them so nothing is called safe on old data.
      store.setItemStatus(userId, itemRowId, pe.reconnect ? 'reconnect' : 'error', pe.message);
      for (const c of store.cards(userId)) if (c.plaidItemId === itemRowId) store.saveCard(userId, { ...c, syncError: pe.message });
      return { count: 0, error: pe.message, purchases: '' };
    }
  };

  api.post('/plaid/link-token', async (req, res) => {
    if (!needPlaid(res)) return;
    if ((req as AuthedRequest).user.isDemo && plaid!.env === 'production') return void res.status(403).json({ error: 'Create an account to link a real bank.' });
    const bankId = req.body?.bankId;
    const item = bankId ? store.item(uid(req), String(bankId)) : null;
    if (bankId && !item) return void res.status(404).json({ error: 'Bank not found.' });
    res.json({ linkToken: await client!.linkToken(uid(req), item?.accessToken) });
  });
  api.post('/plaid/exchange', async (req, res) => {
    if (!needPlaid(res)) return;
    if ((req as AuthedRequest).user.isDemo && plaid!.env === 'production') return void res.status(403).json({ error: 'Create an account to link a real bank.' });
    const publicToken = text(req.body?.publicToken, 300);
    if (!publicToken) throw new BadInput('The bank login was cancelled.');
    const { accessToken, itemId } = await client!.exchange(publicToken);
    const id = store.addItem(uid(req), itemId, accessToken, text(req.body?.institution, 80) || 'Your bank');
    const r = await sync(uid(req), id);
    if (!r.error && r.count) {
      // Linking the same bank twice replaces the older connection instead of duplicating its cards.
      const all = store.cards(uid(req));
      const fresh = all.filter((c) => c.plaidItemId === id);
      const bank = store.item(uid(req), id)!.institution;
      for (const old of store.items(uid(req))) {
        const oldCards = all.filter((c) => c.plaidItemId === old.id);
        if (old.id !== id && old.institution === bank && oldCards.length && oldCards.every((o) => fresh.some((f) => f.last4 === o.last4 && f.name === o.name))) {
          await unlink(uid(req), old.id).catch(() => {});
        }
      }
    }
    send(req, res, { message: (r.error ?? (r.count ? `Linked ${r.count} card${r.count === 1 ? '' : 's'}.` : 'Connected, but this bank has no credit cards on it.')) + r.purchases, failed: Boolean(r.error) });
  });
  api.post('/plaid/refresh/:id', async (req, res) => {
    if (!needPlaid(res)) return;
    if (!store.item(uid(req), req.params.id)) return void res.status(404).json({ error: 'Bank not found.' });
    const r = await sync(uid(req), req.params.id);
    send(req, res, { message: r.error ?? (r.purchases ? `Balances updated.${r.purchases}` : 'Balances and purchases updated.'), failed: Boolean(r.error) });
  });
  // Called when the app is opened or used. Refreshes only banks that haven't been refreshed recently.
  api.post('/plaid/auto', async (req, res) => {
    let refreshed = 0;
    if (client) {
      const synced = store.cards(uid(req));
      for (const b of store.items(uid(req))) {
        const times = synced.filter((c) => c.plaidItemId === b.id && c.lastSyncedAt).map((c) => Date.parse(c.lastSyncedAt!));
        const last = Math.max(lastTry.get(b.id) ?? 0, ...times);
        if (b.status === 'reconnect' || now().getTime() - last < AUTO_REFRESH_HOURS * 3600_000) continue;
        await sync(uid(req), b.id, true);
        refreshed++;
      }
    }
    send(req, res, { refreshed });
  });
  const unlink = async (userId: string, id: string) => {
    const item = store.item(userId, id)!;
    if (client) await client.remove(item.accessToken).catch((e) => { if (!(e instanceof PlaidError && e.reconnect)) throw e; });
    for (const c of store.cards(userId)) if (c.plaidItemId === id) store.deleteCard(userId, c.id);
    for (const t of store.txns(userId)) if (t.plaidItemId === id) store.deleteTxn(userId, t.id);
    store.deleteItem(userId, id);
  };
  api.delete('/plaid/:id', async (req, res) => {
    if (!needPlaid(res)) return;
    if (!store.item(uid(req), req.params.id)) return void res.status(404).json({ error: 'Bank not found.' });
    await unlink(uid(req), req.params.id);
    send(req, res, { message: 'Bank disconnected. Its cards and purchases were removed.' });
  });

  // Testers can erase everything, including their bank connections.
  api.delete('/account', async (req, res) => {
    for (const i of store.items(uid(req))) await unlink(uid(req), i.id);
    store.deleteUser(uid(req));
    endSession(store, req, res);
    res.json({ ok: true });
  });

  api.use((_req, res) => void res.status(404).json({ error: 'Not found.' }));
  app.use('/api', api);

  app.use('/api', (err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof BadInput) return void res.status(400).json({ error: err.message });
    if (err instanceof PlaidError) return void res.status(502).json({ error: err.message });
    if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') return void res.status(400).json({ error: "That request isn't valid." });
    console.error('[api]', err?.message ?? err);
    res.status(500).json({ error: 'Something went wrong.' });
  });
  return app;
}
