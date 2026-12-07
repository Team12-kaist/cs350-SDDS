import { useEffect, useState, type ReactNode } from 'react';
import { api } from './api.ts';
import { HomePage } from './pages/HomePage.tsx';
import { AdminDashboard } from './pages/AdminDashboard.tsx';
import { DriverConsole } from './pages/DriverConsole.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { OrderPage } from './pages/OrderPage.tsx';
import { StatusPage } from './pages/StatusPage.tsx';
import type { Me } from './types.ts';
import { Icon } from './components/Icon.tsx';

/** Very small hash router: #/order, #/status, #/login, #/driver, #/admin */
function useHash(): string {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const on = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export function App() {
  const hash = useHash();
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  useEffect(() => {
    api<Me>('/api/auth/me').then(setMe).catch(() => setMe(null));
  }, []);

  const [path, query] = hash.slice(1).split('?');
  const params = new URLSearchParams(query);

  async function logout() {
    await api('/api/auth/logout', { body: {} });
    setMe(null);
    window.location.hash = '#/login';
  }

  let page: ReactNode;
  if (path === '/status') page = <StatusPage key={params.get('no') ?? ''} initialNo={params.get('no') ?? undefined} />;
  else if (path === '/login') page = <LoginPage onLogin={setMe} />;
  else if (path === '/driver' || path === '/admin') {
    const role = path === '/admin' ? 'admin' : 'driver';
    if (me === undefined) page = <p className="loading">Loading…</p>;
    else if (!me || me.role !== role) page = <LoginPage onLogin={setMe} role={role} />; // SEC-01
    else page = role === 'admin' ? <AdminDashboard /> : <DriverConsole />;
  } else if (path === '/order') page = <OrderPage />;
  else page = <HomePage />;

  const link = (href: string, label: string, icon: Parameters<typeof Icon>[0]['name']) => (
    <a href={`#${href}`} className={path === href ? 'active' : ''}>
      <Icon name={icon} size={16} />
      {label}
    </a>
  );

  return (
    <div className="app">
      <header className="topbar">
        <a href="#/" className="logo">
          <span className="logo-mark"><Icon name="scooter" size={20} /></span>
          SDDS
        </a>
        <nav>
          {link('/order', 'Order', 'package')}
          {link('/status', 'Track order', 'search')}
          <span className="sep" />
          {link('/driver', 'Driver', 'scooter')}
          {link('/admin', 'Admin', 'dashboard')}
        </nav>
        <div className="me">
          {me ? (
            <>
              <span className="avatar">{me.userId.slice(0, 2).toUpperCase()}</span>
              <span>
                <b>{me.userId}</b> · {me.role}
              </span>
              <button className="ghost sm" onClick={logout} title="Log out">
                <Icon name="logout" size={15} /> Log out
              </button>
            </>
          ) : (
            <a href="#/login" className="button sm">
              <Icon name="user" size={15} /> Staff log in
            </a>
          )}
        </div>
      </header>
      <main>{page}</main>
    </div>
  );
}
