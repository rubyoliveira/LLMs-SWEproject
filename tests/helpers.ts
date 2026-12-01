import type { AddressInfo } from 'node:net';
import { createApp, type AppOptions } from '../server/app.ts';
import { openStore } from '../server/db.ts';
import { productById } from '../src/engine/catalog.ts';
import type { WalletCard } from '../src/engine/types.ts';

export const NOW = new Date(2026, 10, 30, 12);

export const card = (productId: string, extra: Partial<WalletCard> = {}): WalletCard => {
  const p = productById(productId)!;
  return {
    id: productId, productId, name: p.name, last4: null, network: p.network, balance: 0, creditLimit: 10000,
    statementDay: 15, active: true, enrolledCredits: [], source: 'manual', ...extra,
  };
};

/** Starts the real server on a random port with an in-memory database. */
export async function startServer(options: Partial<AppOptions> = {}) {
  const store = openStore(':memory:');
  const server = createApp({ store, now: () => NOW, ...options }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  /** A separate browser: keeps its own cookie. */
  const browser = () => {
    let cookie = '';
    return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const res = await fetch(base + path, {
        method,
        headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { Cookie: cookie } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return { status: res.status, setCookie: set, data: (await res.json().catch(() => ({}))) as any };
    };
  };
  const signup = async (username: string) => {
    const b = browser();
    const r = await b('POST', '/api/auth/signup', { username, password: 'correct-horse-1' });
    if (r.status !== 200) throw new Error(JSON.stringify(r.data));
    return b;
  };
  return { store, browser, signup, stop: () => { server.closeAllConnections(); server.close(); store.close(); } };
}
