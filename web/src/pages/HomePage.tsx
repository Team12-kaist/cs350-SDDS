import { useState } from 'react';
import { Icon, type IconName } from '../components/Icon.tsx';

const CUSTOMER: Array<{ href: string; title: string; desc: string; icon: IconName }> = [
  { href: '#/order', title: 'Place an order', desc: 'Pick a delivery point on the map and get an order number.', icon: 'package' },
  { href: '#/status', title: 'Track an order', desc: 'Follow your parcel from the sub-hub to your door, live.', icon: 'search' },
];
const STAFF: Array<{ href: string; title: string; desc: string; icon: IconName }> = [
  { href: '#/driver', title: 'Driver console', desc: 'Your route, stops, shifts and capacity.', icon: 'scooter' },
  { href: '#/admin', title: 'Admin dashboard', desc: 'Run the simulation and monitor waves, routes and alerts.', icon: 'dashboard' },
];

/** Start page */
export function HomePage() {
  const [no, setNo] = useState('');
  return (
    <div>
      <section className="hero">
        <div>
          <h1>Shared delivery, <em>every hour</em>, across campus.</h1>
          <p>Orders are grouped into hourly waves at nearby sub-hubs, so drivers deliver more with less distance.</p>
          <div className="actions">
            <a href="#/order" className="button lg light">
              <Icon name="package" /> Place an order
            </a>
            <a href="#/status" className="button lg outline">
              Track an order
            </a>
          </div>
        </div>
        <div className="hero-track">
          <div className="label-head">
            <span>Tracking</span>
            <span>SDDS · Campus</span>
          </div>
          <h3>Where is my order?</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (no.trim()) window.location.hash = `#/status?no=${no.trim().toUpperCase()}`;
            }}
          >
            <input placeholder="Order number" value={no} onChange={(e) => setNo(e.target.value)} aria-label="Order number" />
            <button className="primary">Track</button>
          </form>
          <p className="hint">You received an 8-character order number when you ordered.</p>
          <div className="barcode" aria-hidden="true" />
          <div className="mono" aria-hidden="true">SDDS-WAVE-DELIVERY</div>
        </div>
      </section>

      <div className="home-section">
        <h3 className="section-title">For customers</h3>
        <div className="home-cards">{CUSTOMER.map((c) => <Card key={c.href} {...c} />)}</div>
      </div>
      <div className="home-section">
        <h3 className="section-title">For staff (login required)</h3>
        <div className="home-cards">{STAFF.map((c) => <Card key={c.href} staff {...c} />)}</div>
      </div>
    </div>
  );
}

function Card({ href, title, desc, icon, staff }: { href: string; title: string; desc: string; icon: IconName; staff?: boolean }) {
  return (
    <a href={href} className={`home-card${staff ? ' staff' : ''}`}>
      <span className="icon-bubble"><Icon name={icon} size={24} /></span>
      <span>
        <h3>{title}</h3>
        <p>{desc}</p>
      </span>
      <span className="chev"><Icon name="chevron" /></span>
    </a>
  );
}
