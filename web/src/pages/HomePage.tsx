/** Start page: short introduction and links to the four screens. */
const PAGES = [
  { href: '#/order', title: 'Order', desc: 'Place a delivery order as a customer.' },
  { href: '#/status', title: 'Order status', desc: 'Look up or cancel an order with its order number.' },
  { href: '#/driver', title: 'Driver console', desc: 'See your route, shifts and capacity. Login required.' },
  { href: '#/admin', title: 'Admin dashboard', desc: 'Run the simulation and monitor waves, routes and alerts. Login required.' },
];

export function HomePage() {
  return (
    <div className="home">
      <section className="home-intro">
        <h2>SDDS</h2>
        <p>Wave-based delivery dispatch simulation. Choose a screen to start.</p>
      </section>
      <div className="home-cards">
        {PAGES.map((p) => (
          <a key={p.href} href={p.href} className="home-card">
            <h3>{p.title}</h3>
            <p>{p.desc}</p>
          </a>
        ))}
      </div>
    </div>
  );
}