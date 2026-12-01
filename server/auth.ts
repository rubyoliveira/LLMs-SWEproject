import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { NextFunction, Request, Response } from 'express';
import type { Store, UserRow } from './db.ts';

const scrypt = promisify(crypto.scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
const COOKIE = 'rr_session';
const SESSION_MS = 7 * 24 * 3600_000;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}
const DUMMY = `${'00'.repeat(16)}:${'00'.repeat(64)}`;
export async function checkPassword(password: string, stored: string | null): Promise<boolean> {
  // Always do the work, so a missing user takes as long as a wrong password.
  const [salt, hash] = (stored ?? DUMMY).split(':').map((x) => Buffer.from(x, 'hex'));
  const same = crypto.timingSafeEqual(await scrypt(password, salt, 64), hash);
  return same && stored !== null;
}

const sha = (t: string) => crypto.createHash('sha256').update(t).digest('hex');
const readCookie = (req: Request) =>
  (req.headers.cookie ?? '').split(';').map((x) => x.trim()).find((x) => x.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? null;

export function startSession(store: Store, req: Request, res: Response, userId: string) {
  const old = readCookie(req);
  if (old) store.deleteSession(sha(old));
  const token = crypto.randomBytes(32).toString('hex');
  store.createSession(userId, sha(token), Date.now() + SESSION_MS);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: SESSION_MS, path: '/' });
}
export function endSession(store: Store, req: Request, res: Response) {
  const token = readCookie(req);
  if (token) store.deleteSession(sha(token));
  res.clearCookie(COOKIE, { path: '/' });
}
export const currentUser = (store: Store, req: Request): UserRow | null => {
  const token = readCookie(req);
  return token ? store.userForSession(sha(token)) : null;
};

export interface AuthedRequest extends Request { user: UserRow }
export const requireUser = (store: Store) => (req: Request, res: Response, next: NextFunction) => {
  const user = currentUser(store, req);
  if (!user) return void res.status(401).json({ error: 'Please log in.' });
  (req as AuthedRequest).user = user;
  next();
};

/** Allow `max` hits per key per window. */
export function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  return {
    blocked(key: string): boolean {
      const h = hits.get(key);
      return Boolean(h && h.reset > Date.now() && h.n >= max);
    },
    hit(key: string) {
      if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < Date.now()) hits.delete(k);
      const h = hits.get(key);
      if (!h || h.reset < Date.now()) hits.set(key, { n: 1, reset: Date.now() + windowMs });
      else h.n++;
    },
    clear(key: string) { hits.delete(key); },
  };
}
