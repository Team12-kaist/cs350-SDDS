import { useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import type { Me } from '../types.ts';

/** Login for drivers and administrators (EIR-08, EIR-14, SEC-01) */
export function LoginPage({ onLogin, role }: { onLogin: (me: Me) => void; role?: 'admin' | 'driver' }) {
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const me = await api<Me>('/api/auth/login', { body: { userId, password } });
      onLogin(me);
      window.location.hash = me.role === 'admin' ? '#/admin' : '#/driver';
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const title = role === 'admin' ? 'Admin log in' : role === 'driver' ? 'Driver log in' : 'Staff log in';
  return (
    <form className="panel narrow login-card" onSubmit={submit}>
      <span className="login-icon"><Icon name={role === 'driver' ? 'scooter' : role === 'admin' ? 'dashboard' : 'shield'} size={26} /></span>
      <div>
        <h2>{title}</h2>
        <p className="hint">{role ? `Log in with a ${role} account to open this page.` : 'For drivers and administrators.'}</p>
      </div>
      <label>
        ID
        <input value={userId} onChange={(e) => setUserId(e.target.value)} autoFocus autoComplete="username" />
      </label>
      <label>
        Password
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      </label>
      {error && (
        <div className="callout danger">
          <Icon name="alert" />
          <div>{error}</div>
        </div>
      )}
      <button className="primary lg block" disabled={busy}>
        {busy ? 'Logging in…' : 'Log in'}
      </button>
    </form>
  );
}
