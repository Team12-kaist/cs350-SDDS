import { useEffect, useState } from 'react';
import { formatSimTime } from '../../../engine/time.ts';
import { api } from '../api.ts';
import { Icon, type IconName } from '../components/Icon.tsx';
import { MapView } from '../components/MapView.tsx';
import type { MapInfo, OrderStatusView } from '../types.ts';

/** "D2(Tue) 13:05" → "13:05" */
const hhmm = (t: number) => formatSimTime(t).slice(-5);

const STEPS: Array<{ title: string; icon: IconName }> = [
  { title: 'Order received', icon: 'receipt' },
  { title: 'Arrived at sub-hub', icon: 'hub' },
  { title: 'Driver assigned', icon: 'user' },
  { title: 'Out for delivery', icon: 'scooter' },
  { title: 'Delivered', icon: 'check' },
];

/** Index of the current step for each order status */
const STEP_OF: Record<string, number> = { received: 0, in_transit: 0, at_subhub: 1, assigned: 2, out_for_delivery: 3, delivered: 4 };

/**
 * Order Status Page (EIR-05 – EIR-07): delivery tracking for one order.
 * Shows only the order that was entered; refreshes every second.
 */
export function StatusPage({ initialNo }: { initialNo?: string }) {
  const [input, setInput] = useState(initialNo ?? '');
  const [orderNo, setOrderNo] = useState(initialNo ?? '');
  const [order, setOrder] = useState<OrderStatusView | null>(null);
  const [map, setMap] = useState<MapInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    api<MapInfo>('/api/public/map').then(setMap).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!orderNo) return;
    let alive = true;
    const load = () =>
      api<OrderStatusView>(`/api/public/orders/${encodeURIComponent(orderNo)}`)
        .then((o) => alive && (setOrder(o), setError(null)))
        .catch((e: Error & { status?: number }) => alive && (setOrder(null), setError(e.status === 404 ? 'We could not find an order with this number.' : e.message)));
    load();
    const id = setInterval(load, 1000); // live updates without reload
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [orderNo]);

  async function cancel() {
    if (!order) return;
    setConfirming(false);
    try {
      const r = await api<{ message?: string }>(`/api/public/orders/${order.orderNo}/cancel`, { body: {} });
      setMessage({ ok: true, text: r.message ?? 'Your order has been cancelled.' });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message }); // FR-EXC-03: rejected after departure
    }
  }

  function lookUp(no: string) {
    const n = no.trim().toUpperCase();
    setMessage(null);
    setConfirming(false);
    setOrder(null);
    setError(null);
    setOrderNo(n);
    window.history.replaceState(null, '', n ? `#/status?no=${n}` : '#/status');
  }

  return (
    <div>
      <section className="track-search">
        <h1>Track your order</h1>
        <p>Enter the 8-character order number you received when ordering.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            lookUp(input);
          }}
        >
          <input className="lg" placeholder="e.g. 7KQ2M9XA" value={input} onChange={(e) => setInput(e.target.value)} aria-label="Order number" />
          <button className="primary lg">
            <Icon name="search" /> Track
          </button>
        </form>
      </section>

      {!orderNo && (
        <div className="empty">
          <div className="icon-bubble"><Icon name="package" size={28} /></div>
          Your delivery progress will appear here.
        </div>
      )}
      {error && (
        <div className="callout danger" style={{ maxWidth: 640, margin: '0 auto' }}>
          <Icon name="alert" />
          <div><b>Order not found</b>{error}</div>
        </div>
      )}
      {orderNo && !order && !error && <p className="loading">Loading…</p>}

      {order && (
        <div className="track-layout">
          <div className="stack">
            <TrackHeader order={order} />
            {message && (
              <div className={`callout ${message.ok ? 'ok' : 'danger'}`}>
                <Icon name={message.ok ? 'check' : 'alert'} />
                <div>{message.text}</div>
              </div>
            )}
            <section className="panel">
              <h2>Delivery progress</h2>
              <Timeline order={order} />
            </section>
            <section className="panel">
              <h2>Order details</h2>
              <table className="kv">
                <tbody>
                  <tr><th>Order number</th><td className="mono">{order.orderNo}</td></tr>
                  <tr><th>Ordered at</th><td>{formatSimTime(order.createdAt)}</td></tr>
                  <tr><th>Sub-hub</th><td>{order.hubId}</td></tr>
                  <tr><th>Delivery point</th><td>({order.location.x.toFixed(1)}, {order.location.y.toFixed(1)}) km</td></tr>
                </tbody>
              </table>
              {order.cancellable && !confirming && (
                <button className="danger block" style={{ marginTop: 14 }} onClick={() => setConfirming(true)}>
                  Cancel order
                </button>
              )}
              {order.cancellable && order.departureTime !== null && !confirming && (
                <p className="hint">You can cancel until the driver departs at {hhmm(order.departureTime)}.</p>
              )}
              {confirming && (
                <div className="callout warn" style={{ marginTop: 14 }}>
                  <Icon name="alert" />
                  <div style={{ flex: 1 }}>
                    <b>Cancel this order?</b>
                    This cannot be undone.
                    <div className="confirm-bar">
                      <button className="danger solid sm" onClick={cancel}>Yes, cancel</button>
                      <button className="sm" onClick={() => setConfirming(false)}>Keep order</button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>
          <section className="card map-card">
            {map ? (
              <TrackMap map={map} order={order} />
            ) : (
              <p className="loading">Loading map…</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function TrackHeader({ order: o }: { order: OrderStatusView }) {
  const minutesLeft = o.estimatedDelivery !== null ? Math.max(0, Math.round(o.estimatedDelivery - o.now)) : null;
  let title: string;
  let sub: string;
  switch (o.status) {
    case 'received':
    case 'in_transit':
      title = 'Order received';
      sub = `Your parcel is on its way to sub-hub ${o.hubId} (expected ${hhmm(o.hubArrivalAt)}).`;
      break;
    case 'at_subhub':
      title = 'Waiting at the sub-hub';
      sub = `Your parcel is at sub-hub ${o.hubId}. Drivers are planned every hour; the next wave starts at ${hhmm(o.nextWaveTime)}.`;
      break;
    case 'assigned':
      title = 'Driver assigned';
      sub = o.departureTime !== null ? `The driver leaves sub-hub ${o.hubId} at ${hhmm(o.departureTime)}.` : 'A driver will pick up your parcel soon.';
      break;
    case 'out_for_delivery':
      title = 'Out for delivery';
      sub = o.stopsBefore ? `${o.stopsBefore} ${o.stopsBefore === 1 ? 'stop' : 'stops'} before yours.` : 'You are the next stop!';
      break;
    case 'delivered':
      title = 'Delivered';
      sub = o.deliveredAt !== null ? `Delivered at ${formatSimTime(o.deliveredAt)}.` : 'Your parcel has been delivered.';
      break;
    default:
      title = 'Order cancelled';
      sub = o.cancelledAt !== null ? `Cancelled at ${formatSimTime(o.cancelledAt)}.` : 'This order was cancelled.';
  }
  return (
    <section className="card track-head">
      <span className="pill">
        <span className="dot" style={{ color: o.status === 'cancelled' ? '#77776f' : '#ff5a1f' }} />
        <span className="mono">{o.orderNo}</span>
      </span>
      <div className="status-title">{title}</div>
      <div className="muted">{sub}</div>
      {o.delayed && o.status !== 'delivered' && o.status !== 'cancelled' && (
        <div className="callout warn" style={{ marginTop: 12 }}>
          <Icon name="clock" />
          <div><b>Slight delay</b>Your order was moved to a later wave because drivers were busy. It keeps priority in the next wave.</div>
        </div>
      )}
      {minutesLeft !== null && o.estimatedDelivery !== null && (
        <div className="eta">
          <span>Arriving around</span>
          <span className="big">{hhmm(o.estimatedDelivery)}</span>
          <span className="spacer" />
          <span>{minutesLeft === 0 ? 'any minute' : `in ${minutesLeft} min`}</span>
        </div>
      )}
      {o.status === 'delivered' && o.deliveredAt !== null && (
        <div className="eta">
          <Icon name="check" />
          <span>Delivered</span>
          <span className="big">{hhmm(o.deliveredAt)}</span>
        </div>
      )}
    </section>
  );
}

function Timeline({ order: o }: { order: OrderStatusView }) {
  const cancelled = o.status === 'cancelled';
  const cur = STEP_OF[o.status] ?? -1;
  const times: Array<string | null> = [
    formatSimTime(o.createdAt),
    o.hubArrivalAt <= o.now || cur >= 1 ? hhmm(o.hubArrivalAt) : `expected ${hhmm(o.hubArrivalAt)}`,
    cur >= 2 ? 'Route planned' : null,
    o.departureTime !== null ? (cur >= 3 ? hhmm(o.departureTime) : `departs ${hhmm(o.departureTime)}`) : null,
    o.deliveredAt !== null ? hhmm(o.deliveredAt) : o.estimatedDelivery !== null ? `ETA ${hhmm(o.estimatedDelivery)}` : null,
  ];
  return (
    <ol className="timeline">
      {STEPS.map((s, i) => {
        const state = cancelled ? 'todo' : i < cur || (cur === 4 && i === 4) ? 'done' : i === cur ? 'current' : 'todo';
        return (
          <li key={s.title} className={state}>
            <span className="dot"><Icon name={state === 'done' ? 'check' : s.icon} size={14} strokeWidth={2.5} /></span>
            <div>
              <div className="t-title">{s.title}</div>
              {times[i] && <div className="t-sub">{times[i]}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function TrackMap({ map, order: o }: { map: MapInfo; order: OrderStatusView }) {
  const hub = map.hubs.find((h) => h.hubId === o.hubId);
  const focus = hub ? [hub.location, o.location] : [o.location];
  return (
    <>
      <MapView
        map={map}
        size={760}
        destination={o.location}
        focus={focus}
        drivers={o.driver ? [o.driver] : []}
      />
      <div className="legend">
        <span><i style={{ background: '#dc2626' }} />Your delivery point</span>
        <span><i style={{ background: '#121212', borderRadius: 1 }} />Sub-hub</span>
        {o.driver && <span><i className="tri" style={{ background: '#16a34a' }} />Your driver</span>}
      </div>
    </>
  );
}
