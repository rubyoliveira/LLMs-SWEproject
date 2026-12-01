import type { Fetch } from '../server/plaid.ts';

/** A stand-in for Plaid's API whose behaviour tests can change. */
export function plaidSandbox() {
  const calls: { path: string; body: any }[] = [];
  const control = {
    fail: null as null | { path: string; code: string } | { path: string; network: true },
    accounts: [
      { account_id: 'c1', type: 'credit', subtype: 'credit card', name: 'Plaid Credit Card', official_name: 'Plaid Diamond 12.5% APR Interest Credit Card', mask: '3333', balances: { current: 410, limit: 2000 } },
      { account_id: 'd1', type: 'depository', subtype: 'checking', name: 'Plaid Checking', mask: '0000', balances: { available: 100, current: 110 } },
    ] as any[],
    transactions: [] as any[],
    liabilities: [{ account_id: 'c1', last_statement_issue_date: '2026-11-12' }] as any[],
  };
  const reply = (status: number, data: any) => ({ ok: status < 400, status, json: async () => data }) as any;
  const plaidFetch: Fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    const body = JSON.parse(String(init?.body));
    calls.push({ path, body });
    const f = control.fail;
    if (f && f.path === path) {
      if ('network' in f) throw new Error('socket hang up');
      return reply(400, { error_code: f.code, error_message: 'raw plaid text' });
    }
    switch (path) {
      case '/link/token/create': return reply(200, { link_token: 'link-sandbox-1' });
      case '/item/public_token/exchange': return body.public_token === 'good' ? reply(200, { access_token: 'access-secret-1', item_id: 'item-1' }) : reply(400, { error_code: 'INVALID_PUBLIC_TOKEN' });
      case '/accounts/balance/get': return reply(200, { accounts: control.accounts });
      case '/liabilities/get': return reply(200, { liabilities: { credit: control.liabilities } });
      case '/transactions/get': return reply(200, { transactions: control.transactions.slice(body.options.offset, body.options.offset + 2), total_transactions: control.transactions.length });
      case '/item/remove': return reply(200, {});
      default: return reply(404, { error_code: 'NOT_FOUND' });
    }
  };
  return { calls, control, options: { plaid: { clientId: 'id', secret: 'sec', env: 'sandbox' as const }, plaidFetch } };
}
