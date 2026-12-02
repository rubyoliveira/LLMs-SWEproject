import React, { useState } from 'react';
import { api, type Card, type State } from '../api';
import { CARD_PRODUCTS, PLAID_TEST_CARDS, productById } from '../engine/catalog';
import { CATEGORY_LABEL, type Category } from '../engine/types';
import { field, link, muted, primary, secondary } from '../ui';
import { Modal } from './Modal';

const CUSTOM_CATEGORIES: Category[] = ['dining', 'grocery', 'gas', 'flights', 'streaming', 'retail'];
const str = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));
const toNum = (s: string) => (s.trim() === '' ? null : Number(s));

interface Props { card: Card | null; startWith?: string | null; testCards?: boolean; onClose: () => void; onState: (s: State) => void; toast: (m: string) => void }

export const CardModal: React.FC<Props> = ({ card, startWith, testCards, onClose, onState, toast }) => {
  const linked = card?.source === 'plaid';
  const [pick, setPick] = useState<string>(card ? card.productId ?? (card.customRates ? 'custom' : '') : startWith ?? '');
  const [name, setName] = useState(card?.name ?? '');
  const [last4, setLast4] = useState(card?.last4 ?? '');
  const [balance, setBalance] = useState(str(card?.balance));
  const [limit, setLimit] = useState(str(card?.creditLimit));
  const [day, setDay] = useState(str(card?.statementDay));
  const [network, setNetwork] = useState<string>(card?.network ?? '');
  const [base, setBase] = useState(str(card?.customRates?.base) || '1');
  const [rates, setRates] = useState<Record<string, string>>(Object.fromEntries(Object.entries(card?.customRates?.rates ?? {}).map(([k, v]) => [k, String(v)])));
  const [credits, setCredits] = useState<string[]>(card?.enrolledCredits ?? []);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const product = productById(pick);
  const custom = pick === 'custom';
  const choose = (id: string) => {
    setPick(id);
    setCredits([]);
    const t = card ? undefined : productById(id)?.sandbox;
    if (t) { setLast4(t.last4); setBalance(str(t.balance)); setLimit(str(t.creditLimit)); setDay(str(t.statementDay)); }
    else if (product?.sandbox && !card) { setLast4(''); setBalance(''); setLimit(''); setDay(''); }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = {
      productId: product?.id ?? null, name, last4, network: network || null, statementDay: toNum(day), active: card?.active ?? true, enrolledCredits: credits,
      balance: toNum(balance), creditLimit: toNum(limit),
      customRates: custom ? { base: Number(base), rates: Object.fromEntries(Object.entries(rates).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, Number(v)])) } : null,
    };
    try {
      onState(await api<State>(card ? 'PUT' : 'POST', card ? `/cards/${encodeURIComponent(card.id)}` : '/cards', body));
      toast(card ? 'Card saved' : 'Card added');
      onClose();
    } catch (err: any) { setError(err.message); setBusy(false); }
  };
  const remove = async () => {
    if (!card || !window.confirm(`Remove ${card.name} from your wallet?`)) return;
    try { onState(await api<State>('DELETE', `/cards/${encodeURIComponent(card.id)}`)); toast('Card removed'); onClose(); } catch (err: any) { setError(err.message); }
  };

  return (
    <Modal title={card ? 'Edit card' : 'Add a card'} onClose={onClose}>
      <form className="space-y-4 text-sm" onSubmit={save}>
        <label className="block font-medium">Which card is it?
          <select className={`${field} mt-1.5`} value={pick} onChange={(e) => choose(e.target.value)} required>
            <option value="" disabled>Choose a card</option>
            {[...new Set(CARD_PRODUCTS.map((p) => p.issuer))].sort().map((issuer) => (
              <optgroup key={issuer} label={issuer}>
                {CARD_PRODUCTS.filter((p) => p.issuer === issuer).sort((a, b) => a.name.localeCompare(b.name)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </optgroup>
            ))}
            {(testCards || product?.sandbox) && <optgroup label="Plaid test cards">{PLAID_TEST_CARDS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
            <option value="custom">My card isn't listed</option>
          </select>
        </label>
        {product?.sandbox && <p className={`${muted} text-xs`}>This isn't a real card. Its rewards are made up for testing.</p>}
        {product?.sourceUrl && <p className={`${muted} text-xs`}>Rewards copied from the <a className={link} href={product.sourceUrl} target="_blank" rel="noreferrer">issuer's page</a>.</p>}
        {custom && (
          <div className="space-y-3">
            <label className="block font-medium">Card name<input className={`${field} mt-1.5`} value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} /></label>
            <label className="block font-medium">Network
              <select className={`${field} mt-1.5`} value={network} onChange={(e) => setNetwork(e.target.value)}>
                <option value="">Not sure</option><option value="visa">Visa</option><option value="mastercard">Mastercard</option><option value="amex">American Express</option><option value="discover">Discover</option>
              </select>
            </label>
            <p className="font-medium">Rewards (%)</p>
            <div className="grid grid-cols-2 gap-2">
              <label className={muted}>Everything<input className={`${field} mt-1`} inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} required /></label>
              {CUSTOM_CATEGORIES.map((c) => <label key={c} className={muted}>{CATEGORY_LABEL[c]}<input className={`${field} mt-1`} inputMode="decimal" value={rates[c] ?? ''} onChange={(e) => setRates({ ...rates, [c]: e.target.value })} /></label>)}
            </div>
          </div>
        )}
        {(product?.credits.length ?? 0) > 0 && (
          <fieldset><legend className="font-medium mb-1.5">Credits you've enrolled in</legend>
            {product!.credits.map((c) => (
              <label key={c.id} className="flex items-center gap-2.5 py-1">
                <input type="checkbox" checked={credits.includes(c.id)} onChange={(e) => setCredits(e.target.checked ? [...credits, c.id] : credits.filter((x) => x !== c.id))} />{c.title}
              </label>
            ))}
          </fieldset>
        )}
        {!linked && (
          <div className="grid grid-cols-2 gap-3">
            <label className="font-medium">Balance<input className={`${field} mt-1.5`} inputMode="decimal" placeholder="0 if none" required value={balance} onChange={(e) => setBalance(e.target.value)} /></label>
            <label className="font-medium">Last 4 digits<input className={`${field} mt-1.5`} inputMode="numeric" maxLength={4} placeholder="Optional" value={last4} onChange={(e) => setLast4(e.target.value)} /></label>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="font-medium">Credit limit<input className={`${field} mt-1.5`} inputMode="decimal" placeholder="Optional" value={limit} onChange={(e) => setLimit(e.target.value)} /></label>
          <label className="font-medium">Statement day<input className={`${field} mt-1.5`} inputMode="numeric" placeholder="1 to 31" value={day} onChange={(e) => setDay(e.target.value)} /></label>
        </div>
        {error && <p role="alert" className="text-rose-700 dark:text-rose-400">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button className={`${primary} flex-1`} disabled={busy}>{card ? 'Save' : 'Add card'}</button>
          {card && <button type="button" className={secondary} onClick={remove}>Remove</button>}
        </div>
      </form>
    </Modal>
  );
};
