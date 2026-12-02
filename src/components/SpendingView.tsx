import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { api, dollars, niceDate, type State } from '../api';
import { CATEGORY_LABEL, type Category } from '../engine/types';
import { productById } from '../engine/catalog';
import { owedOn, owedWarning } from '../engine/recommend';
import { iso } from '../engine/dates';
import { muted, panel, secondary } from '../ui';

export const SpendingView: React.FC<{ state: State; onState: (s: State) => void; toast: (m: string) => void; isDemo: boolean }> = ({ state, onState, toast, isDemo }) => {
  const since = new Date();
  since.setDate(since.getDate() - 30);
  const recent = state.txns.filter((t) => t.date >= iso(since));
  const total = recent.reduce((s, t) => s + t.amount, 0);
  const back = recent.reduce((s, t) => s + (t.rewardValue ?? 0) + t.creditApplied, 0);
  const sums = new Map<Category, number>();
  for (const t of recent) sums.set(t.category, (sums.get(t.category) ?? 0) + t.amount);
  const cards = state.cards.filter((c) => c.active || c.balance > 0 || recent.some((t) => t.cardId === c.id));
  const owed = owedOn(state.cards);
  const limit = cards.some((c) => c.creditLimit === null) ? null : cards.reduce((s, c) => s + c.creditLimit!, 0);
  const checking = state.settings.checkingBalance;
  const warning = owedWarning(owed, state.settings);
  const unknown = recent.filter((t) => t.rewardValue === null).length;
  const imported = recent.some((t) => t.plaidItemId);
  const cats = [...sums].filter(([, amt]) => amt > 0).sort((a, b) => b[1] - a[1]);

  const remove = async (id: string) => {
    try { onState(await api<State>('DELETE', `/purchases/${id}`)); toast('Purchase removed'); } catch (e: any) { toast(e.message); }
  };

  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true);
    try {
      const messages: string[] = [];
      for (const b of state.banks) {
        const s = await api<State>('POST', `/plaid/refresh/${b.id}`, {});
        onState(s);
        if (s.message) messages.push(s.message);
      }
      toast([...new Set(messages)].join(' '));
    } catch (e: any) { toast(e.message); } finally { setBusy(false); }
  };

  const cardList = cards.length > 0 && (
    <section className={`${panel} p-5`}>
      <h2 className="font-semibold">Your cards</h2>
      <ul className="divide-y divide-[#f0ece7] dark:divide-[#2f2d31]">
        {cards.map((c) => {
          const mine = recent.filter((t) => t.cardId === c.id);
          const pct = c.creditLimit ? Math.max(0, Math.round((c.balance / c.creditLimit) * 1000) / 10) : null;
          const paid = (c.payments ?? []).filter((p) => p.date >= iso(since)).reduce((s, p) => s + p.amount, 0);
          const facts: [string, string][] = [
            ['Available', c.creditLimit !== null ? dollars(c.creditLimit - c.balance) : 'Limit not set'],
            ['Spent', dollars(mine.reduce((s, t) => s + t.amount, 0))],
            ...(c.payments ? [['Paid', dollars(paid)] as [string, string]] : []),
            ['Rewards', mine.length && mine.every((t) => t.rewardValue === null) ? 'Unknown' : dollars(mine.reduce((s, t) => s + (t.rewardValue ?? 0) + t.creditApplied, 0))],
            ...(c.statementDay ? [['Statement day', String(c.statementDay)] as [string, string]] : []),
          ];
          return (
            <li key={c.id} className="py-4 last:pb-0 text-sm">
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                <span className="font-medium flex items-center gap-2"><span className="w-6 h-4 rounded shrink-0" style={{ background: productById(c.productId)?.color ?? '#8b8680' }} aria-hidden />{c.name}{c.last4 && <span className={`${muted} font-normal`}>••{c.last4}</span>}</span>
                <span><span className="font-medium">{dollars(c.balance)}</span><span className={muted}>{c.creditLimit !== null ? ` of ${dollars(c.creditLimit)}` : ' owed'}{pct !== null && ` · ${pct}%`}</span></span>
              </div>
              {pct !== null && <div className="h-1.5 rounded-full bg-[#eae5df] dark:bg-[#2e2c30] mt-2"><div className="h-full rounded-full bg-[#74455d] dark:bg-[#c98bb1]" style={{ width: `${Math.min(100, pct)}%` }} /></div>}
              <dl className="flex flex-wrap gap-x-6 gap-y-2 mt-3">
                {facts.map(([k, v]) => <div key={k}><dt className={`${muted} text-xs`}>{k}</dt><dd className="font-medium">{v}</dd></div>)}
              </dl>
              {c.stale && <p className="text-amber-700 dark:text-amber-400 mt-2">{c.syncError ?? 'This balance is out of date.'}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Spending</h1>
        <p className={`${muted} text-sm mt-1`}>Last 30 days{isDemo ? ', sample data' : ''}</p>
      </div>
      {state.banks.length > 0 && <button type="button" className={secondary} disabled={busy} onClick={refresh}>{busy ? 'Refreshing…' : 'Refresh purchases'}</button>}
      </div>
      {warning && (
        <div role="alert" className="rounded-2xl border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-5 flex gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-700 dark:text-rose-400" aria-hidden />
          <div>
            <p className="font-semibold text-rose-800 dark:text-rose-300">{warning.headline}</p>
            <p className="text-sm mt-1">{warning.reason}</p>
          </div>
        </div>
      )}
      {(cards.length > 0 || recent.length > 0) && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className={`${panel} p-5`}><p className={`${muted} text-sm`}>Owed now</p><p className={`text-2xl font-bold tracking-tight mt-1 ${warning ? 'text-rose-700 dark:text-rose-400' : ''}`}>{dollars(owed)}</p>{limit !== null && <p className={`${muted} text-sm`}>of {dollars(limit)} limit</p>}</div>
          <div className={`${panel} p-5`}><p className={`${muted} text-sm`}>Checking balance</p><p className="text-2xl font-bold tracking-tight mt-1">{checking === null ? 'Not set' : dollars(checking)}</p>{checking === null && <p className={`${muted} text-sm`}>Add it in Wallet</p>}{checking !== null && state.settings.checkingStale && <p className="text-amber-700 dark:text-amber-400 text-sm">Out of date</p>}</div>
          <div className={`${panel} p-5`}><p className={`${muted} text-sm`}>Spent</p><p className="text-2xl font-bold tracking-tight mt-1">{dollars(total)}</p></div>
          <div className={`${panel} p-5`}><p className={`${muted} text-sm`}>Rewards</p><p className="text-2xl font-bold tracking-tight mt-1">{dollars(back)}</p></div>
        </div>
      )}
      {recent.length === 0 && cardList}
      {recent.length === 0 ? (
        <div className={`${panel} p-8 text-center ${muted}`}>{state.banks.length > 0 ? 'No purchases yet. Click "Refresh purchases" to load them from your bank.' : 'Nothing yet. Tap "I used this card" after asking about a purchase.'}</div>
      ) : (
        <>
          <p className={`${muted} text-sm`}>Spent is everything charged in the last 30 days. Owed is your card balance now, after payments.</p>
          {cardList}
          {imported && <p className={`${muted} text-sm`}>Rewards on bank purchases are estimates.{unknown > 0 && ` ${unknown} ${unknown === 1 ? 'is' : 'are'} left out because we don't know that card's rewards.`}</p>}
          <section className={`${panel} p-5`}>
            <h2 className="font-semibold mb-4">By category</h2>
            <ul className="space-y-3 text-sm">
              {cats.map(([c, amt]) => (
                <li key={c}>
                  <div className="flex justify-between mb-1"><span>{CATEGORY_LABEL[c]}</span><span className="font-medium">{dollars(amt)}</span></div>
                  <div className="h-1.5 rounded-full bg-[#eae5df] dark:bg-[#2e2c30]"><div className="h-full rounded-full bg-[#74455d] dark:bg-[#c98bb1]" style={{ width: `${(amt / cats[0][1]) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          </section>
          <section className={`${panel} p-5`}>
            <h2 className="font-semibold mb-2">Purchases</h2>
            <ul className="text-sm divide-y divide-[#f0ece7] dark:divide-[#2f2d31]">
              {recent.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-4 py-3">
                  <span className="min-w-0"><span className="font-medium">{t.merchant}</span><span className={`${muted} block text-xs mt-0.5`}>{niceDate(t.date)} · {t.cardName}{t.pending && ' · Pending'}{t.amount < 0 && ' · Refund'}</span></span>
                  <span className="text-right whitespace-nowrap"><span className="font-medium">{dollars(t.amount)}</span>{!t.plaidItemId && <button type="button" className={`${muted} block ml-auto text-xs mt-0.5 hover:underline cursor-pointer`} onClick={() => remove(t.id)}>Remove</button>}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
};
