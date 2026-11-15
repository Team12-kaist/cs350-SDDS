import { useEffect, useState, type ReactNode } from 'react';
import { api } from './api.ts';
import { HomePage } from './pages/HomePage.tsx';
import { AdminDashboard } from './pages/AdminDashboard.tsx';
import { DriverConsole } from './pages/DriverConsole.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { OrderPage } from './pages/OrderPage.tsx';
import { StatusPage } from './pages/StatusPage.tsx';
import type { Me } from './types.ts';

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
  if (path === '/status') page = <StatusPage initialNo={params.get('no') ?? undefined} />;
  else if (path === '/login') page = <LoginPage onLogin={setMe} />;
  else if (path === '/driver' || path === '/admin') {
    const role = path === '/admin' ? 'admin' : 'driver';
    if (me === undefined) page = <p>Loading…</p>;
    else if (!me || me.role !== role) page = <LoginPage onLogin={setMe} />; // SEC-01
    else page = role === 'admin' ? <AdminDashboard /> : <DriverConsole />;
  } else if (path === '/order') page = <OrderPage />;
  else page = <HomePage />;

  return (
    <div className="app">
      <header>
        <h1><a href="#/" className="logo">SDDS</a></h1>
        <nav>
          <a href="#/order" className={path === '/order' ? 'active' : ''}>Order</a>
          <a href="#/status" className={path === '/status' ? 'active' : ''}>Order status</a>
          <a href="#/driver" className={path === '/driver' ? 'active' : ''}>Driver console</a>
          <a href="#/admin" className={path === '/admin' ? 'active' : ''}>Admin dashboard</a>
        </nav>
        <div className="me">
          {me ? (
            <>
              {me.userId} ({me.role}) <button onClick={logout}>Log out</button>
            </>
          ) : (
            <a href="#/login">Log in</a>
          )}
        </div>
      </header>
      <main>{page}</main>
    </div>
  );
}
