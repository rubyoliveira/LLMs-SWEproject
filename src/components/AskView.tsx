import React, { useEffect, useState } from 'react';
import { ArrowUp, Check } from 'lucide-react';
import { api, dollars, niceDate, type Answer, type State } from '../api';
import type { Confirmed } from '../engine/interpret';
import type { CardResult } from '../engine/recommend';
import { field, link, muted, panel, primary, secondary } from '../ui';

const EXAMPLES = ['Chipotle $18', 'Groceries at Whole Foods $85', 'Can I afford $180 headphones?'];

interface Props { state: State; onState: (s: State) => void; onWallet: () => void; toast: (m: string) => void }

export const AskView: React.FC<Props & { seed: { prompt: string; n: number } | null }> = ({ seed, state, onState, onWallet, toast }) => {
  const [input, setInput] = useState('');
  const [asked, setAsked] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const ask = async (prompt: string, confirm: Confirmed = {}) => {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setError('');
    setAsked(prompt);
    setAnswer(null);
    try {
      setAnswer(await api<Answer>('POST', '/ask', { prompt, confirm }));
      setInput('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { if (seed) ask(seed.prompt); }, [seed]);

  const empty = state.cards.length === 0;
  return (
    <div className="space-y-5">
      {!asked && (
        <div className="text-center pt-10 sm:pt-20 pb-3">
          <h1 className="text-3xl font-bold tracking-tight">What are you buying?</h1>
          <p className={`${muted} mt-2`}>I'll tell you which of your cards to use.</p>
        </div>
      )}
      {empty && !asked ? (
        <div className={`${panel} p-6 text-center`}>
          <p className="mb-4">Add your cards first, so I know what to compare.</p>
          <button type="button" className={primary} onClick={onWallet}>Add a card</button>
        </div>
      ) : (
        <form className="relative" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
          <input aria-label="What are you buying?" className={`${field} py-4 pl-5 pr-14 text-base rounded-2xl`} value={input} onChange={(e) => setInput(e.target.value)} maxLength={300}
            placeholder={asked ? 'Ask about another purchase' : 'Store and amount, like "Chipotle $18"'} />
          <button type="submit" aria-label="Ask" disabled={busy || !input.trim()} className={`${primary} absolute right-2.5 top-1/2 -translate-y-1/2 !p-0 w-10 h-10`}><ArrowUp className="w-5 h-5" /></button>
        </form>
      )}
      {!asked && !empty && (
        <div className="flex flex-wrap justify-center gap-2">
          {EXAMPLES.map((x) => <button key={x} type="button" className={`${secondary} !py-2`} onClick={() => ask(x)}>{x}</button>)}
        </div>
      )}
      <div aria-live="polite" className="space-y-4">
        {asked && <p className={`${muted} text-sm px-1`}>You asked: <span className="text-[#191919] dark:text-white">{asked}</span></p>}
        {busy && <div className={`${panel} p-6 ${muted}`}>Checking your cards…</div>}
        {error && <div role="alert" className={`${panel} p-6 text-rose-700 dark:text-rose-400`}>{error}</div>}
        {answer && <AnswerCard key={JSON.stringify(answer)} answer={answer} prompt={asked} ask={ask} onState={onState} onWallet={onWallet} toast={toast} />}
      </div>
    </div>
  );
};

const AmountForm: React.FC<{ label: string; onAmount: (n: number) => void }> = ({ label, onAmount }) => {
  const [v, setV] = useState('');
  const n = Number(v);
  return (
    <form className="flex gap-2 mt-4" onSubmit={(e) => { e.preventDefault(); if (n > 0) onAmount(n); }}>
      <input aria-label="Amount in dollars" className={`${field} max-w-40`} inputMode="decimal" placeholder="$0.00" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ''))} />
      <button className={secondary} disabled={!(n > 0)}>{label}</button>
    </form>
  );
};

const worth = (r: CardResult) => (r.totalValue !== null ? dollars(r.totalValue) : `${r.rate}${r.unit === 'points' ? 'x' : '%'}`);

const AnswerCard: React.FC<{ answer: Answer; prompt: string; ask: (p: string, c?: Confirmed) => void } & Omit<Props, 'state'>> = ({ answer, prompt, ask, onState, onWallet, toast }) => {
  const [details, setDetails] = useState(false);
  const [saved, setSaved] = useState(false);

  if (answer.kind === 'reject') return <div className={`${panel} p-6`}>{answer.message}</div>;

  if (answer.kind === 'no_cards') {
    return (
      <div className={`${panel} p-6`}>
        <p>{answer.message}</p>
        {answer.notes?.map((n) => <p key={n} className={`${muted} text-sm mt-2`}>{n}</p>)}
        <button type="button" className={`${primary} mt-4`} onClick={onWallet}>Open Wallet</button>
      </div>
    );
  }

  if (answer.kind === 'blocked') {
    const rows: [string, string][] = [];
    rows.push(['Checking account balance', dollars(answer.checking)]);
    if (answer.owed > 0) rows.push(['Already owed on your cards', dollars(answer.owed)]);
    if (answer.amount !== null) {
      rows.push(['This purchase', dollars(answer.amount)]);
      rows.push(['Short by', dollars(answer.owed + answer.amount - answer.checking)]);
    }
    return (
      <div className={`${panel} p-6`}>
        <h2 className="text-xl font-bold tracking-tight text-rose-700 dark:text-rose-400">{answer.headline}</h2>
        <p className={`${muted} mt-1.5`}>{answer.reason}</p>
        <dl className="mt-5 text-sm divide-y divide-[#f0ece7] dark:divide-[#2f2d31]">
          {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className={muted}>{k}</dt><dd className="font-medium text-right">{v}</dd></div>)}
        </dl>
        <button type="button" className={`${secondary} mt-4`} onClick={onWallet}>Update balance in Wallet</button>
      </div>
    );
  }

  if (answer.kind === 'clarify') {
    return (
      <div className={`${panel} p-6`}>
        <h2 className="text-lg font-semibold">{answer.question}</h2>
        <div className="flex flex-wrap gap-2 mt-4">
          {answer.options.map((o) => <button key={o.label} type="button" className={secondary} onClick={() => ask(prompt, o.confirm)}>{o.label}</button>)}
        </div>
        {answer.field === 'amount' && <AmountForm label={answer.options.length ? 'Use this total' : 'Continue'} onAmount={(amount) => ask(prompt, { ...answer.confirm, amount })} />}
      </div>
    );
  }

  if (answer.kind === 'safe') {
    const s = answer.safe;
    const tone = s.verdict === 'safe' ? 'text-emerald-700 dark:text-emerald-400' : s.verdict === 'not_safe' ? 'text-rose-700 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400';
    const rows: [string, string][] = [];
    const owed = (balance: number, pct: number | null) => `${dollars(balance)}${s.creditLimit !== null ? ` of ${dollars(s.creditLimit)}` : ''}${pct !== null ? ` (${pct}%)` : ''}`;
    if (s.cardName) rows.push(['Card', `${s.cardName}${s.last4 ? ` ••${s.last4}` : ''}`]);
    if (s.balanceBefore !== null) rows.push(['Card balance (you owe)', owed(s.balanceBefore, s.utilBefore)]);
    rows.push(['This purchase', dollars(s.amount)]);
    if (s.balanceAfter !== null) rows.push(['Card balance after', owed(s.balanceAfter, s.utilAfter)]);
    if (s.checkingBefore !== null) rows.push(['Checking account balance', dollars(s.checkingBefore)]);
    if (s.checkingAfter !== null) rows.push(['Checking balance after paying for this', dollars(s.checkingAfter)]);
    if (s.verdict === 'pay_early') {
      rows.push(['Pay early', dollars(s.payEarly)]);
      if (s.payBy) rows.push(['Pay by', niceDate(s.payBy)]);
      if (s.checkingAfterPayEarly !== null) rows.push(['Checking balance after paying early', dollars(s.checkingAfterPayEarly)]);
    }
    if (s.checkingBefore !== null) rows.push(['Cushion to keep in checking', dollars(s.buffer)]);
    return (
      <div className={`${panel} p-6`}>
        <h2 className={`text-xl font-bold tracking-tight ${tone}`}>{s.headline}</h2>
        <p className={`${muted} mt-1.5`}>{s.reason}</p>
        <dl className="mt-5 text-sm divide-y divide-[#f0ece7] dark:divide-[#2f2d31]">
          {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className={muted}>{k}</dt><dd className="font-medium text-right">{v}</dd></div>)}
        </dl>
        {s.verdict === 'need_info' && <button type="button" className={`${primary} mt-4`} onClick={onWallet}>Open Wallet</button>}
      </div>
    );
  }

  const [top, ...others] = answer.results;
  const record = async () => {
    try {
      onState(await api<State>('POST', '/purchases', { cardId: top.cardId, amount: answer.amount, category: answer.category, merchantId: answer.merchantId }));
      setSaved(true);
      toast('Saved to Spending');
    } catch (e: any) { toast(e.message); }
  };
  return (
    <div className={`${panel} p-6`}>
      <p className={`${muted} text-sm`}>{[answer.merchant, answer.categoryLabel, answer.amount !== null ? dollars(answer.amount) : null].filter(Boolean).join(' · ')}</p>
      <h2 className="text-2xl font-bold tracking-tight mt-1">Use {top.cardName}</h2>
      <p className="mt-2">
        {top.totalValue !== null ? <>You get about <strong>{dollars(top.totalValue)}</strong> back. </> : null}
        {top.reason.charAt(0).toUpperCase() + top.reason.slice(1)}
        {top.creditApplied > 0 && <>, plus {dollars(top.creditApplied)} from your {top.creditTitle}</>}.
      </p>
      {answer.notes.length > 0 && <ul className={`${muted} text-sm mt-3 space-y-1`}>{answer.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {answer.amount === null
        ? <AmountForm label="See dollars back" onAmount={(amount) => ask(prompt, { ...answer.confirm, amount })} />
        : <button type="button" className={`${primary} mt-5`} disabled={saved} onClick={record}>{saved ? <><Check className="w-4 h-4" />Saved</> : 'I used this card'}</button>}
      <div className="mt-5 pt-4 border-t border-[#f0ece7] dark:border-[#2f2d31]">
        <button type="button" className={`${link} text-sm`} aria-expanded={details} onClick={() => setDetails(!details)}>{details ? 'Hide comparison' : `Compare ${others.length ? 'all cards' : 'and see the source'}`}</button>
        {details && (
          <div className="mt-3 text-sm">
            <ul className="divide-y divide-[#f0ece7] dark:divide-[#2f2d31]">
              {answer.results.map((r) => (
                <li key={r.cardId} className="flex justify-between gap-4 py-2.5">
                  <span><span className="font-medium">{r.cardName}</span><span className={`${muted} block text-xs mt-0.5`}>{r.reason}{r.sourceUrl && <> · <a className="underline" href={r.sourceUrl} target="_blank" rel="noreferrer">issuer terms</a>, checked {niceDate(r.checkedOn!)}</>}</span></span>
                  <span className="font-medium whitespace-nowrap">{worth(r)}</span>
                </li>
              ))}
            </ul>
            <p className={`${muted} text-xs mt-2`}>Points are counted at 1¢ each.</p>
          </div>
        )}
      </div>
    </div>
  );
};
