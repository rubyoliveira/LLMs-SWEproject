import React, { useState } from 'react';
import { Building2, Plus } from 'lucide-react';
import { api, dollars, type Bank, type Card, type State } from '../api';
import { productById } from '../engine/catalog';
import { field, link, muted, panel, primary, secondary } from '../ui';
import { CardModal } from './CardModal';

interface Props { state: State; onState: (s: State) => void; toast: (m: string) => void; isDemo: boolean }

const ago = (iso: string | null | undefined) => {
  if (!iso) return 'never';
  const h = (Date.now() - new Date(iso).getTime()) / 3600_000;
  return h < 1 ? 'just now' : h < 24 ? `${Math.floor(h)}h ago` : `${Math.floor(h / 24)}d ago`;
};

export const WalletView: React.FC<Props> = ({ state, onState, toast, isDemo }) => {
  const [editing, setEditing] = useState<Card | 'new' | null>(null);
  const [busy, setBusy] = useState(false);

  const act = async (method: string, path: string, body?: unknown) => {
    setBusy(true);
    try {
      const s = await api<State>(method, path, body);
      onState(s);
      if (s.message) toast(s.message);
    } catch (e: any) { toast(e.message); } finally { setBusy(false); }
  };

  const connect = async (bank?: Bank) => {
    const Plaid = (window as any).Plaid;
    if (!Plaid) return toast("Plaid didn't load. Check your internet connection and refresh.");
    setBusy(true);
    try {
      const { linkToken } = await api<{ linkToken: string }>('POST', '/plaid/link-token', { bankId: bank?.id });
      Plaid.create({
        token: linkToken,
        onSuccess: (publicToken: string, meta: any) => bank
          ? act('POST', `/plaid/refresh/${bank.id}`, {})
          : act('POST', '/plaid/exchange', { publicToken, institution: meta?.institution?.name }),
        onExit: (err: any) => { setBusy(false); if (err) toast(err.display_message || 'The bank login did not finish.'); },
      }).open();
    } catch (e: any) { toast(e.message); setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Wallet</h1>
        <div className="flex gap-2">
          {state.plaid && !(isDemo && state.plaid === 'production') && <button type="button" className={secondary} disabled={busy} onClick={() => connect()}><Building2 className="w-4 h-4" />Connect bank{state.plaid === 'sandbox' ? ' (test)' : ''}</button>}
          <button type="button" className={primary} onClick={() => setEditing('new')}><Plus className="w-4 h-4" />Add card</button>
        </div>
      </div>
      {isDemo && <p className={`${muted} text-sm`}>These cards are sample data.</p>}

      {state.banks.map((b) => (
        <div key={b.id} className={`${panel} p-4 flex flex-wrap items-center justify-between gap-3 text-sm`}>
          <div><span className="font-medium">{b.institution}</span>{b.error && <p className="text-amber-700 dark:text-amber-400 mt-0.5">{b.error}</p>}</div>
          <div className="flex gap-4">
            {b.status === 'reconnect'
              ? <button type="button" className={link} disabled={busy} onClick={() => connect(b)}>Reconnect</button>
              : <button type="button" className={link} disabled={busy} onClick={() => act('POST', `/plaid/refresh/${b.id}`, {})}>Refresh</button>}
            <button type="button" className={`${muted} hover:underline cursor-pointer`} disabled={busy} onClick={() => { if (window.confirm(`Disconnect ${b.institution} and remove its cards and purchases?`)) act('DELETE', `/plaid/${b.id}`); }}>Disconnect</button>
          </div>
        </div>
      ))}

      {state.cards.length === 0 && <div className={`${panel} p-8 text-center ${muted}`}>No cards yet. Add one to get started.</div>}
      <ul className="space-y-3">
        {state.cards.map((c) => {
          const p = productById(c.productId);
          const unknown = !p && !c.customRates;
          const pct = c.creditLimit ? Math.max(0, Math.round((c.balance / c.creditLimit) * 100)) : null;
          return (
            <li key={c.id} className={`${panel} p-5 ${c.active ? '' : 'opacity-60'}`}>
              <div className="flex items-start gap-3">
                <span className="w-9 h-6 rounded mt-0.5 shrink-0" style={{ background: p?.color ?? '#8b8680' }} aria-hidden />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate">{c.name}{c.last4 && <span className={`${muted} font-normal text-sm`}> ••{c.last4}</span>}</p>
                  <p className={`${muted} text-sm mt-0.5`}>
                    {dollars(c.balance)}{c.creditLimit ? ` of ${dollars(c.creditLimit)}` : ''}{pct !== null ? ` · ${pct}% used` : ''}
                    {c.source === 'plaid' ? ` · updated ${ago(c.lastSyncedAt)}` : ''}
                  </p>
                  {unknown && <p className="text-amber-700 dark:text-amber-400 text-sm mt-1">Choose which card this is, so I know its rewards.</p>}
                  {c.stale && <p className="text-amber-700 dark:text-amber-400 text-sm mt-1">{c.syncError ?? 'This balance is out of date.'}</p>}
                </div>
                <button type="button" className={`${link} text-sm`} onClick={() => setEditing(c)}>{unknown ? 'Choose' : 'Edit'}</button>
              </div>
              <label className={`${muted} text-sm flex items-center gap-2 mt-3 cursor-pointer w-fit`}>
                <input type="checkbox" checked={c.active} disabled={busy} onChange={(e) => act('PATCH', `/cards/${encodeURIComponent(c.id)}/active`, { active: e.target.checked })} />Use in recommendations
              </label>
            </li>
          );
        })}
      </ul>

      <Checking key={`${state.settings.checkingBalance}|${state.settings.emergencyBuffer}`} state={state} onSave={(b) => act('PUT', '/settings', b)} />
      {editing && <CardModal card={editing === 'new' ? null : editing} testCards={state.plaid === 'sandbox'} onClose={() => setEditing(null)} onState={onState} toast={toast} />}
    </div>
  );
};

const Checking: React.FC<{ state: State; onSave: (b: object) => void }> = ({ state, onSave }) => {
  const { checkingBalance, emergencyBuffer } = state.settings;
  const [checking, setChecking] = useState(checkingBalance === null ? '' : String(checkingBalance));
  const [buffer, setBuffer] = useState(String(emergencyBuffer));
  const changed = checking !== (checkingBalance === null ? '' : String(checkingBalance)) || buffer !== String(emergencyBuffer);
  return (
    <form className={`${panel} p-5`} onSubmit={(e) => { e.preventDefault(); onSave({ checkingBalance: checking.trim() === '' ? null : Number(checking), emergencyBuffer: Number(buffer) }); }}>
      <h2 className="font-semibold">Checking account</h2>
      <p className={`${muted} text-sm mt-0.5`}>The cash in your bank account. Used to check whether you can afford something.</p>
      {state.settings.checkingFrom && <p className={`${muted} text-sm mt-1`}>From {state.settings.checkingFrom.bank}, updated {ago(state.settings.checkingFrom.at)}. It updates automatically.</p>}
      {!state.settings.checkingFrom && state.plaid && <p className={`${muted} text-sm mt-1`}>{state.banks.length ? 'You typed this balance. Click Refresh on your bank to use its balance instead.' : 'Connect a bank to fill this in automatically.'}</p>}
      {state.settings.checkingStale && <p className="text-amber-700 dark:text-amber-400 text-sm mt-1">This balance is out of date. Refresh your bank.</p>}
      <div className="grid grid-cols-2 gap-3 mt-4 text-sm">
        <label>Current balance<input className={`${field} mt-1.5`} inputMode="decimal" placeholder="Not set" value={checking} onChange={(e) => setChecking(e.target.value)} /></label>
        <label>Cushion to always keep<input className={`${field} mt-1.5`} inputMode="decimal" value={buffer} onChange={(e) => setBuffer(e.target.value)} required /></label>
      </div>
      {changed && <button className={`${primary} mt-4`}>Save</button>}
    </form>
  );
};
