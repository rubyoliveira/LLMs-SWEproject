import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // HMR can be turned off with DISABLE_HMR=true (used by AI Studio).
    hmr: process.env.DISABLE_HMR !== 'true',
    // data/ holds the user database. Never serve or watch it, or the server code.
    watch: process.env.DISABLE_HMR === 'true' ? null : { ignored: ['**/data/**'] },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem,key,db}', '**/.git/**', '**/data/*.db*', '**/data/*.key', '**/server/**', '**/server.ts'] },
  },
});
