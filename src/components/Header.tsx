import React, { useEffect, useRef, useState } from 'react';
import { BarChart2, CreditCard, Menu, MessageSquare } from 'lucide-react';

export type Tab = 'ask' | 'wallet' | 'spending';
const TABS: { id: Tab; label: string; Icon: typeof Menu }[] = [
  { id: 'ask', label: 'Ask', Icon: MessageSquare },
  { id: 'wallet', label: 'Wallet', Icon: CreditCard },
  { id: 'spending', label: 'Spending', Icon: BarChart2 },
];
export interface MenuItem { label: string; onClick: () => void; danger?: boolean }

const Tabs: React.FC<{ tab: Tab; onTab: (t: Tab) => void }> = ({ tab, onTab }) => (
  <>
    {TABS.map(({ id, label, Icon }) => (
      <button key={id} type="button" onClick={() => onTab(id)} aria-current={tab === id ? 'page' : undefined}
        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium cursor-pointer transition-colors ${tab === id ? 'bg-[#74455d]/10 text-[#74455d] dark:bg-[#c98bb1]/20 dark:text-[#d9a6c5]' : 'text-[#6b6660] dark:text-[#a39ea6] hover:text-[#191919] dark:hover:text-white'}`}>
        <Icon className="w-4 h-4" aria-hidden />{label}
      </button>
    ))}
  </>
);

export const Header: React.FC<{ tab: Tab; onTab: (t: Tab) => void; menu: MenuItem[][]; username: string }> = ({ tab, onTab, menu, username }) => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  return (
    <>
      <header className="sticky top-0 z-30 bg-[#f7f6f4]/95 dark:bg-[#171718]/95 border-b border-[#e9e6e2] dark:border-[#272629]">
        <div className="max-w-4xl mx-auto h-16 px-4 grid grid-cols-[1fr_auto_1fr] items-center">
          <span className="flex items-center gap-2.5 font-bold tracking-tight"><img src="/icons/icon-192.png" alt="" width={36} height={36} className="w-9 h-9 shrink-0" />RocketRewards</span>
          <nav className="hidden sm:flex gap-1"><Tabs tab={tab} onTab={onTab} /></nav>
          <span className="sm:hidden" />
          <div className="relative justify-self-end" ref={box}>
            <button type="button" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)} className="w-10 h-10 rounded-xl flex items-center justify-center hover:bg-[#eae6e1] dark:hover:bg-[#252427] cursor-pointer"><Menu className="w-5 h-5" /></button>
            {open && (
              <div className="absolute right-0 mt-2 w-60 bg-white dark:bg-[#201f22] border border-[#e8e4df] dark:border-[#2f2d31] rounded-2xl shadow-lg py-2 text-sm">
                <p className="px-4 py-1.5 text-xs text-[#6b6660] dark:text-[#a39ea6] truncate">Logged in as {username}</p>
                {menu.map((group, i) => (
                  <div key={i} className="border-t border-[#f0ece7] dark:border-[#2f2d31] py-1">
                    {group.map((m) => (
                      <button key={m.label} type="button" onClick={() => { setOpen(false); m.onClick(); }}
                        className={`block w-full text-left px-4 py-2 hover:bg-[#f3efea] dark:hover:bg-[#29272b] cursor-pointer ${m.danger ? 'text-rose-700 dark:text-rose-400' : ''}`}>{m.label}</button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>
      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-[#1c1b1d] border-t border-[#e8e4df] dark:border-[#2b292c] flex justify-around py-2"><Tabs tab={tab} onTab={onTab} /></nav>
    </>
  );
};
