import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Settings, Txn, WalletCard } from '../src/engine/types.ts';

/**
 * All storage. Every function that touches user data takes a userId and filters on it,
 * so no route can read or change another user's rows even with a correct id.
 */
export interface PlaidItem {
  id: string;
  itemId: string;
  accessToken: string;
  institution: string;
  status: 'ok' | 'reconnect' | 'error';
  error: string | null;
}

export interface UserRow { id: string; username: string; isDemo: boolean }

export type Store = ReturnType<typeof openStore>;

export function openStore(file: string, secretKey?: Buffer) {
  let key: Buffer;
  if (file === ':memory:') {
    key = secretKey ?? crypto.randomBytes(32);
  } else {
    const dir = path.dirname(file);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const keyFile = path.join(dir, 'secret.key');
    if (!secretKey && !fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.randomBytes(32), { mode: 0o600 });
    key = secretKey ?? fs.readFileSync(keyFile);
  }
  const db = new DatabaseSync(file);
  if (file !== ':memory:') fs.chmodSync(file, 0o600);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0, checking REAL, buffer REAL NOT NULL DEFAULT 200, checking_item TEXT, checking_at TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS cards (
      id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL,
      seq INTEGER PRIMARY KEY AUTOINCREMENT, UNIQUE (user_id, id));
    CREATE TABLE IF NOT EXISTS txns (
      id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, date TEXT NOT NULL, data TEXT NOT NULL,
      seq INTEGER PRIMARY KEY AUTOINCREMENT, UNIQUE (user_id, id));
    CREATE TABLE IF NOT EXISTS plaid_items (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, item_id TEXT NOT NULL,
      token_enc TEXT NOT NULL, institution TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ok', error TEXT);
  `);

  const encrypt = (s: string) => {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([c.update(s, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
  };
  const decrypt = (s: string) => {
    const b = Buffer.from(s, 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  };
  const toItem = (r: any): PlaidItem => ({ id: r.id, itemId: r.item_id, accessToken: decrypt(r.token_enc), institution: r.institution, status: r.status, error: r.error });
  const toUser = (r: any): UserRow => ({ id: r.id, username: r.username, isDemo: r.is_demo === 1 });

  return {
    createUser(username: string, passwordHash: string | null, isDemo = false): UserRow {
      const id = crypto.randomUUID();
      db.prepare('INSERT INTO users (id, username, password_hash, is_demo, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, username, passwordHash, isDemo ? 1 : 0, new Date().toISOString());
      return { id, username, isDemo };
    },
    findLogin(username: string): { id: string; passwordHash: string | null } | null {
      const r: any = db.prepare('SELECT id, password_hash FROM users WHERE username = ?').get(username);
      return r ? { id: r.id, passwordHash: r.password_hash } : null;
    },
    deleteUser(userId: string) { db.prepare('DELETE FROM users WHERE id = ?').run(userId); },

    createSession(userId: string, tokenHash: string, expiresAt: number) {
      db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, userId, expiresAt);
    },
    userForSession(tokenHash: string): UserRow | null {
      const r: any = db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?').get(tokenHash, Date.now());
      return r ? toUser(r) : null;
    },
    deleteSession(tokenHash: string) { db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash); },

    settings(userId: string): Settings {
      const r: any = db.prepare('SELECT checking, buffer FROM users WHERE id = ?').get(userId);
      return { checkingBalance: r.checking, emergencyBuffer: r.buffer };
    },
    /** Values typed by the user. These no longer depend on a bank. */
    saveSettings(userId: string, s: Settings) {
      db.prepare('UPDATE users SET checking = ?, buffer = ?, checking_item = NULL, checking_at = NULL WHERE id = ?').run(s.checkingBalance, s.emergencyBuffer, userId);
    },
    saveLinkedChecking(userId: string, balance: number, itemRowId: string, at: string) {
      db.prepare('UPDATE users SET checking = ?, checking_item = ?, checking_at = ? WHERE id = ?').run(balance, itemRowId, at, userId);
    },
    /** The bank the checking balance came from, if any. `ok` is false when its last refresh failed. */
    checkingSource(userId: string): { item: string; bank: string | null; at: string; ok: boolean } | null {
      const r: any = db.prepare('SELECT u.checking_item AS item, u.checking_at AS at, p.status AS status, p.institution AS bank FROM users u LEFT JOIN plaid_items p ON p.id = u.checking_item AND p.user_id = u.id WHERE u.id = ? AND u.checking_item IS NOT NULL').get(userId);
      return r ? { item: r.item, bank: r.bank, at: r.at, ok: r.status === 'ok' } : null;
    },

    cards(userId: string): WalletCard[] {
      return db.prepare('SELECT data FROM cards WHERE user_id = ? ORDER BY seq').all(userId).map((r: any) => JSON.parse(r.data));
    },
    card(userId: string, cardId: string): WalletCard | null {
      const r: any = db.prepare('SELECT data FROM cards WHERE user_id = ? AND id = ?').get(userId, cardId);
      return r ? JSON.parse(r.data) : null;
    },
    saveCard(userId: string, card: WalletCard) {
      db.prepare('INSERT INTO cards (id, user_id, data) VALUES (?, ?, ?) ON CONFLICT (user_id, id) DO UPDATE SET data = excluded.data')
        .run(card.id, userId, JSON.stringify(card));
    },
    deleteCard(userId: string, cardId: string): boolean {
      return db.prepare('DELETE FROM cards WHERE user_id = ? AND id = ?').run(userId, cardId).changes > 0;
    },

    txns(userId: string): Txn[] {
      return db.prepare('SELECT data FROM txns WHERE user_id = ? ORDER BY date DESC, seq DESC').all(userId).map((r: any) => JSON.parse(r.data));
    },
    addTxn(userId: string, t: Txn) {
      db.prepare('INSERT INTO txns (id, user_id, date, data) VALUES (?, ?, ?, ?)').run(t.id, userId, t.date, JSON.stringify(t));
    },
    updateTxn(userId: string, t: Txn) {
      db.prepare('UPDATE txns SET data = ? WHERE user_id = ? AND id = ?').run(JSON.stringify(t), userId, t.id);
    },
    txn(userId: string, id: string): Txn | null {
      const r: any = db.prepare('SELECT data FROM txns WHERE user_id = ? AND id = ?').get(userId, id);
      return r ? JSON.parse(r.data) : null;
    },
    deleteTxn(userId: string, id: string) { db.prepare('DELETE FROM txns WHERE user_id = ? AND id = ?').run(userId, id); },

    items(userId: string): PlaidItem[] {
      return db.prepare('SELECT * FROM plaid_items WHERE user_id = ?').all(userId).map(toItem);
    },
    item(userId: string, id: string): PlaidItem | null {
      const r = db.prepare('SELECT * FROM plaid_items WHERE user_id = ? AND id = ?').get(userId, id);
      return r ? toItem(r) : null;
    },
    addItem(userId: string, itemId: string, accessToken: string, institution: string): string {
      const id = crypto.randomUUID();
      db.prepare('INSERT INTO plaid_items (id, user_id, item_id, token_enc, institution) VALUES (?, ?, ?, ?, ?)')
        .run(id, userId, itemId, encrypt(accessToken), institution);
      return id;
    },
    setItemStatus(userId: string, id: string, status: PlaidItem['status'], error: string | null) {
      db.prepare('UPDATE plaid_items SET status = ?, error = ? WHERE user_id = ? AND id = ?').run(status, error, userId, id);
    },
    deleteItem(userId: string, id: string) { db.prepare('DELETE FROM plaid_items WHERE user_id = ? AND id = ?').run(userId, id); },
    /** Test helper: the value actually written to disk. */
    rawToken(id: string): string { return (db.prepare('SELECT token_enc FROM plaid_items WHERE id = ?').get(id) as any).token_enc; },
    close() { db.close(); },
  };
}
