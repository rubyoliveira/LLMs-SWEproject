import type { WalletCard, Network } from '../src/engine/types.ts';
import { matchProduct, productById } from '../src/engine/catalog.ts';

export type Fetch = typeof fetch;
export interface PlaidConfig { clientId: string; secret: string; env: 'sandbox' | 'production' }

export function plaidFromEnv(): PlaidConfig | null {
  const clientId = (process.env.PLAID_CLIENT_ID ?? '').trim();
  const secret = (process.env.PLAID_SECRET ?? '').trim();
  if (!clientId || !secret || /^(MY_|YOUR_)/i.test(clientId) || /^(MY_|YOUR_)/i.test(secret)) return null;
  return { clientId, secret, env: process.env.PLAID_ENV?.trim() === 'production' ? 'production' : 'sandbox' };
}

/** `reconnect` means the user has to log in to their bank again; otherwise trying later may work. */
export class PlaidError extends Error {
  constructor(message: string, public reconnect: boolean, public code: string) { super(message); }
}
const RECONNECT = new Set(['ITEM_LOGIN_REQUIRED', 'PENDING_EXPIRATION', 'PENDING_DISCONNECT', 'INVALID_ACCESS_TOKEN', 'ITEM_NOT_FOUND', 'ACCESS_NOT_GRANTED', 'USER_PERMISSION_REVOKED']);
const FRIENDLY: Record<string, string> = {
  INSTITUTION_DOWN: 'The bank is down right now. Try again later.',
  INSTITUTION_NOT_RESPONDING: "The bank isn't responding. Try again later.",
  RATE_LIMIT_EXCEEDED: 'Too many refreshes. Try again in a few minutes.',
  INVALID_PUBLIC_TOKEN: 'That bank login expired. Please connect again.',
  INVALID_API_KEYS: 'The Plaid keys on this server are wrong.',
};

export interface LinkedAccounts { cards: WalletCard[]; checking: number | null }

export function plaidClient(cfg: PlaidConfig, doFetch: Fetch = fetch) {
  const base = `https://${cfg.env}.plaid.com`;

  async function call(path: string, body: object): Promise<any> {
    let res: Awaited<ReturnType<Fetch>>;
    let data: any;
    try {
      res = await doFetch(base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: cfg.clientId, secret: cfg.secret, ...body }),
        signal: AbortSignal.timeout(20000),
      });
      data = await res.json();
    } catch {
      throw new PlaidError("Couldn't reach Plaid. Try again later.", false, 'NETWORK');
    }
    if (!res.ok || data.error_code) {
      const code = String(data.error_code ?? `HTTP_${res.status}`);
      const reconnect = RECONNECT.has(code);
      throw new PlaidError(reconnect ? 'Your bank needs you to log in again.' : FRIENDLY[code] ?? 'The bank connection failed. Try again later.', reconnect, code);
    }
    return data;
  }

  return {
    call,
    async linkToken(userId: string, accessToken?: string): Promise<string> {
      const d = await call('/link/token/create', {
        client_name: 'RocketRewards', country_codes: ['US'], language: 'en',
        user: { client_user_id: userId },
        // Update mode (reconnecting a broken login) must not request products again.
        ...(accessToken ? { access_token: accessToken } : { products: ['transactions'], required_if_supported_products: ['liabilities'] }),
      });
      return d.link_token;
    },
    async exchange(publicToken: string): Promise<{ accessToken: string; itemId: string }> {
      const d = await call('/item/public_token/exchange', { public_token: publicToken });
      return { accessToken: d.access_token, itemId: d.item_id };
    },
    async remove(accessToken: string) { await call('/item/remove', { access_token: accessToken }); },

    /** Every transaction since a date, or null if Plaid is still collecting them from the bank. */
    async transactions(accessToken: string, since: string, until: string): Promise<any[] | null> {
      const all: any[] = [];
      for (;;) {
        let d: any;
        try {
          d = await call('/transactions/get', { access_token: accessToken, start_date: since, end_date: until, options: { count: 500, offset: all.length } });
        } catch (e) {
          if (e instanceof PlaidError && e.code === 'PRODUCT_NOT_READY') return null;
          throw e;
        }
        all.push(...d.transactions);
        if (!d.transactions.length || all.length >= d.total_transactions) return all;
      }
    },

    /** Live balances. Fields the bank doesn't give us stay null; nothing is filled in. */
    async accounts(accessToken: string, institution: string, itemRowId: string, now: Date): Promise<LinkedAccounts> {
      const d = await call('/accounts/balance/get', {
        access_token: accessToken,
        // Capital One requires this; other banks ignore it.
        options: { min_last_updated_datetime: new Date(now.getTime() - 24 * 3600_000).toISOString().replace(/\.\d+Z$/, 'Z') },
      });
      const statementDay = new Map<string, number>();
      try {
        const l = await call('/liabilities/get', { access_token: accessToken });
        for (const c of l.liabilities?.credit ?? []) {
          const day = Number(String(c.last_statement_issue_date ?? '').slice(8, 10));
          if (c.account_id && day >= 1 && day <= 31) statementDay.set(c.account_id, day);
        }
      } catch { /* optional: some banks don't offer it */ }

      const cards: WalletCard[] = [];
      let checking: number | null = null;
      for (const a of d.accounts ?? []) {
        if (a.type === 'depository' && a.subtype === 'checking') {
          const amt = a.balances?.available ?? a.balances?.current;
          if (typeof amt === 'number') checking = Math.round(((checking ?? 0) + amt) * 100) / 100;
        }
        if (a.type !== 'credit') continue;
        const name: string = a.official_name || a.name || 'Linked card';
        const productId = matchProduct(`${a.name ?? ''} ${a.official_name ?? ''}`, institution);
        const product = productById(productId);
        const known = typeof a.balances?.current === 'number';
        cards.push({
          id: `plaid-${a.account_id}`, productId, customRates: null,
          name: product?.name ?? name, last4: a.mask ?? null,
          network: product?.network ?? (/american express|amex/i.test(`${institution} ${name}`) ? 'amex' : null) as Network | null,
          balance: known ? a.balances.current : 0,
          creditLimit: typeof a.balances?.limit === 'number' ? a.balances.limit : null,
          statementDay: statementDay.get(a.account_id) ?? null,
          active: true, enrolledCredits: [], source: 'plaid', plaidItemId: itemRowId,
          lastSyncedAt: known ? a.balances.last_updated_datetime ?? now.toISOString() : null,
          syncError: known ? null : "The bank didn't share this balance.",
        });
      }
      return { cards, checking };
    },
  };
}
