import { useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import type { Me } from '../types.ts';

/** Login for drivers and administrators (EIR-08, EIR-14, SEC-01) */
export function LoginPage({ onLogin }: { onLogin: (me: Me) => void }) {
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      const me = await api<Me>('/api/auth/login', { body: { userId, password } });
      onLogin(me);
      window.location.hash = me.role === 'admin' ? '#/admin' : '#/driver';
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form className="panel narrow" onSubmit={submit}>
      <h2>Login</h2>
      <label>
        ID
        <input value={userId} onChange={(e) => setUserId(e.target.value)} autoFocus />
      </label>
      <label>
        Password
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <button className="primary">Log in</button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}
