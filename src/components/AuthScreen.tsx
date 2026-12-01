import React, { useState } from 'react';
import { api } from '../api';
import { field, link, muted, panel, primary, secondary } from '../ui';

export const AuthScreen: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [isNew, setIsNew] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (path: string, body: object) => {
    setBusy(true);
    setError('');
    try {
      await api('POST', path, body);
      onDone();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-4">
      <div className="w-12 h-12 rounded-2xl bg-[#74455d] dark:bg-[#c98bb1] text-white dark:text-[#181517] font-bold flex items-center justify-center mb-4">RR</div>
      <h1 className="text-2xl font-bold tracking-tight">RocketRewards</h1>
      <p className={`${muted} text-sm mt-1 mb-6`}>Know which card to use before you pay.</p>
      <div className={`${panel} w-full max-w-sm p-6`}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(isNew ? '/auth/signup' : '/auth/login', { username, password }); }}>
          <label className="block text-sm font-medium">Username
            <input className={`${field} mt-1.5`} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
          </label>
          <label className="block text-sm font-medium">Password
            <input className={`${field} mt-1.5`} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={isNew ? 'new-password' : 'current-password'} minLength={isNew ? 8 : undefined} required />
            {isNew && <span className={`${muted} text-xs font-normal`}>At least 8 characters</span>}
          </label>
          {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{error}</p>}
          <button className={`${primary} w-full`} disabled={busy}>{isNew ? 'Create account' : 'Log in'}</button>
        </form>
        <button type="button" className={`${link} text-sm mt-4 w-full text-center`} onClick={() => { setIsNew(!isNew); setError(''); }}>
          {isNew ? 'I already have an account' : 'Create an account'}
        </button>
        <div className="border-t border-[#eee9e3] dark:border-[#2f2d31] my-5" />
        <button type="button" className={`${secondary} w-full`} disabled={busy} onClick={() => run('/auth/demo', {})}>Try it with sample cards</button>
      </div>
    </main>
  );
};
