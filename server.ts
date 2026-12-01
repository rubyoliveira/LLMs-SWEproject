import express from 'express';
import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './server/app.ts';
import { openStore } from './server/db.ts';
import { geminiFromEnv } from './server/gemini.ts';
import { plaidFromEnv } from './server/plaid.ts';

dotenv.config({ quiet: true });
const root = path.dirname(fileURLToPath(import.meta.url));
const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT) || 3000;
// Only this computer can reach the dev server. Set HOST=0.0.0.0 to open it up.
const host = process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1');

const suggest = geminiFromEnv();
const plaid = plaidFromEnv();
const app = createApp({ store: openStore(process.env.DB_FILE || path.join(root, 'data', 'rocketrewards.db')), suggest, plaid });
if (production) app.set('trust proxy', 1);

if (production) {
  const dist = path.join(root, 'dist');
  if (!fs.existsSync(dist)) throw new Error('Run "npm run build" first.');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}

app.listen(port, host, () => {
  console.log(`\nRocketRewards is running: http://localhost:${port}`);
  console.log(`  Gemini: ${suggest ? 'on' : 'off (add GEMINI_API_KEY to .env)'}`);
  console.log(`  Plaid:  ${plaid ? plaid.env : 'off (add PLAID_CLIENT_ID and PLAID_SECRET to .env)'}\n`);
});
