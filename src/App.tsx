import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, type State, type User } from './api';
import { AuthScreen } from './components/AuthScreen';
import { Header, type Tab } from './components/Header';
import { AskView } from './components/AskView';
import { WalletView } from './components/WalletView';
import { SpendingView } from './components/SpendingView';
import { CardModal } from './components/CardModal';
import { CardMatcherModal } from './components/CardMatcherModal';
import { StressTestModal } from './components/StressTestModal';
import { TddTestModal } from './components/TddTestModal';
import { ResearchPaperModal } from './components/ResearchPaperModal';
import { productForMatch } from './utils/cardMatcher';

type Extra = 'matcher' | 'stress' | 'tdd' | 'paper' | null;

export default function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [state, setState] = useState<State | null>(null);
  const [tab, setTab] = useState<Tab>('ask');
  const [visit, setVisit] = useState(0);
  const [extra, setExtra] = useState<Extra>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [seed, setSeed] = useState<{ prompt: string; n: number } | null>(null);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState('');
  const [dark, setDark] = useState(() => localStorage.getItem('rr_theme') === 'dark');
  const timer = useRef<number | undefined>(undefined);

  const toast = useCallback((m: string) => {
    window.clearTimeout(timer.current);
    setMessage(m);
    timer.current = window.setTimeout(() => setMessage(''), 4000);
  }, []);

  // Quietly update bank balances and purchases. The server skips banks that are already fresh.
  const who = useRef<string | null>(null);
  who.current = user ? user.username : null;
  const autoRefresh = useCallback(async (username: string) => {
    try {
      const s = await api<State>('POST', '/plaid/auto', {});
      if (s.refreshed && who.current === username) setState(s);
    } catch { /* the old balances stay, marked with their age */ }
  }, []);

  const load = useCallback(async () => {
    try {
      const { user: u } = await api<{ user: User | null }>('GET', '/auth/me');
      setState(u ? await api<State>('GET', '/state') : null);
      setUser(u);
      setFailed('');
    } catch (e: any) {
      setFailed(e.message);
    }
  }, []);
  useEffect(() => {
    // Older versions kept wallets and an API key in the browser. Remove them.
    for (const k of ['rr_user_cards', 'rr_active_card_ids', 'rr_custom_gemini_key', 'rr_last_plaid_sync']) localStorage.removeItem(k);
    load();
  }, [load]);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('rr_theme', dark ? 'dark' : 'light');
  }, [dark]);

  // Every tab click, including the current tab, starts that screen fresh.
  const go = async (t: Tab) => {
    setTab(t);
    setSeed(null);
    setVisit((v) => v + 1);
    window.scrollTo(0, 0);
    try {
      const fresh = await api<State>('GET', '/state');
      // If something was saved (or they logged out) while this loaded, keep that instead.
      setState((now) => (now === state ? fresh : now));
    } catch (e: any) { toast(e.message); }
  };

  const banks = state?.banks.length ?? 0;
  const username = user?.username;
  useEffect(() => {
    if (!username || !banks) return;
    const run = () => { if (document.visibilityState === 'visible') autoRefresh(username); };
    run();
    const every = window.setInterval(run, 30 * 60_000);
    document.addEventListener('visibilitychange', run);
    return () => { window.clearInterval(every); document.removeEventListener('visibilitychange', run); };
  }, [username, banks, autoRefresh]);

  const leave = async (method: string, path: string) => {
    try { await api(method, path, method === 'POST' ? {} : undefined); } catch (e: any) { return toast(e.message); }
    setState(null);
    setUser(null);
    setTab('ask');
    setSeed(null);
  };

  if (failed) return <main className="min-h-screen flex items-center justify-center p-6 text-center"><p>{failed} <button type="button" className="underline cursor-pointer" onClick={load}>Try again</button></p></main>;
  if (user === undefined) return <main className="min-h-screen" />;
  if (!user || !state) return <AuthScreen onDone={load} />;

  const menu = [
    [{ label: 'Find a new card', onClick: () => setExtra('matcher') }, { label: dark ? 'Light mode' : 'Dark mode', onClick: () => setDark(!dark) }],
    [{ label: 'Research paper', onClick: () => setExtra('paper') }, { label: '1,000-scenario test', onClick: () => setExtra('stress') }, { label: 'Unit tests', onClick: () => setExtra('tdd') }],
    [
      { label: 'Log out', onClick: () => leave('POST', '/auth/logout') },
      { label: 'Delete my account', danger: true, onClick: () => { if (window.confirm('Delete your account, cards, purchases and bank connections? This cannot be undone.')) leave('DELETE', '/account'); } },
    ],
  ];

  return (
    <div className="min-h-screen">
      <Header tab={tab} onTab={go} menu={menu} username={user.isDemo ? 'demo' : user.username} />
      <main className="max-w-2xl mx-auto px-4 pt-6 pb-28">
        <div hidden={tab !== 'ask'}><AskView key={visit} seed={seed} state={state} onState={setState} onWallet={() => go('wallet')} toast={toast} /></div>
        {tab === 'wallet' && <WalletView state={state} onState={setState} toast={toast} isDemo={user.isDemo} />}
        {tab === 'spending' && <SpendingView state={state} onState={setState} toast={toast} isDemo={user.isDemo} />}
      </main>

      <CardMatcherModal isOpen={extra === 'matcher'} onClose={() => setExtra(null)} userCards={state.cards} onEnrollCard={(c) => { setExtra(null); setAdding(productForMatch(c.id) ?? 'custom'); }} />
      <StressTestModal isOpen={extra === 'stress'} onClose={() => setExtra(null)} onTestScenarioInCopilot={(p) => { setExtra(null); setTab('ask'); setSeed({ prompt: p, n: Date.now() }); }} />
      <TddTestModal isOpen={extra === 'tdd'} onClose={() => setExtra(null)} />
      <ResearchPaperModal isOpen={extra === 'paper'} onClose={() => setExtra(null)} />
      {adding && <CardModal card={null} startWith={adding} testCards={state.plaid === 'sandbox'} onClose={() => setAdding(null)} onState={setState} toast={toast} />}

      <div role="status" aria-live="polite">
        {message && <div className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#191919] dark:bg-white text-white dark:text-[#191919] px-4 py-2.5 rounded-xl text-sm font-medium shadow-lg">{message}</div>}
      </div>
    </div>
  );
}
