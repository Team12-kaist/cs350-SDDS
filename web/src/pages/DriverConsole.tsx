import { useEffect, useRef, useState } from 'react';
import { formatSimTime } from '../../../engine/time.ts';
import { api, fmtKm, useEventStream } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import { DRIVER_COLORS, MapView } from '../components/MapView.tsx';
import { DRIVER_STATUS_LABEL, type DriverView } from '../types.ts';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
type ShiftRow = { enabled: boolean; start: string; end: string };

/** Driver Console (EIR-08 – EIR-13). Shows only the logged-in driver's data (SEC-02). */
export function DriverConsole() {
  const { data, connected } = useEventStream<DriverView>('/api/driver/events');
  const [notice, setNotice] = useState<string | null>(null);
  const lastRoute = useRef<string | null | undefined>(undefined);

  // EIR-11: notify when a new route is assigned
  useEffect(() => {
    const id = data?.currentRoute?.routeId ?? null;
    if (lastRoute.current !== undefined && id && id !== lastRoute.current) {
      setNotice(`New route assigned: ${id}`);
    }
    if (data) lastRoute.current = id;
  }, [data]);

  if (!data) return <p className="loading">{connected ? 'Loading…' : 'Connecting…'}</p>;
  const { driver, currentRoute: route, clock } = data;

  return (
    <div className="two-col">
      <div>
        <section className="card driver-head">
          <span className="avatar">{driver.driverId}</span>
          <div>
            <div className="name">{driver.name}</div>
            <span className="pill">
              <span className="dot" style={{ color: DRIVER_COLORS[driver.status] }} />
              {DRIVER_STATUS_LABEL[driver.status]}
            </span>
          </div>
          <span className="spacer" />
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 700 }}>{clock.label}</div>
            <span className={`live${connected ? '' : ' off'}`}>{connected ? 'LIVE' : 'Reconnecting'}</span>
          </div>
        </section>
        {notice && (
          <div className="toast">
            <Icon name="bell" /> {notice}
            <button className="sm" onClick={() => setNotice(null)}>OK</button>
          </div>
        )}
        <section className="card map-card">
          <MapView
            map={data.map}
            routes={route ? [route] : []}
            drivers={[driver]}
            animateDrivers={clock.running && clock.mode === 'simulation'}
            highlightDriverId={driver.driverId}
            focus={route?.polyline}
            size={640}
          />
        </section>
      </div>
      <aside>
        <section className="panel">
          <h2>Current route</h2>
          {!route && <p className="hint">No route assigned. New routes are planned at every wave (on the hour).</p>}
          {route && (
            <>
              <div className="row wrap" style={{ marginTop: 0 }}>
                <span className="pill"><Icon name="route" size={14} /> {route.routeId}</span>
                <span className="pill"><Icon name="hub" size={14} /> {route.hubId}</span>
                <span className="pill"><Icon name="clock" size={14} /> departs {formatSimTime(route.departureTime).slice(-5)}</span>
                <span className="pill">{fmtKm(route.deadheadKm + route.routeKm)}</span>
              </div>
              <p className="hint">
                {route.stops.filter((s) => s.delivered).length} of {route.stops.length} delivered
              </p>
              <ol className="stops">
                {route.stops.map((s) => (
                  <li key={s.orderNo} className={s.delivered ? 'done' : s === route.stops.find((x) => !x.delivered) ? 'next' : ''}>
                    <span className="num">{s.delivered ? <Icon name="check" size={12} strokeWidth={3} /> : s.sequenceNo}</span>
                    <span className="mono">{s.orderNo}</span>
                    <span className="eta">{s.delivered ? 'Delivered' : `ETA ${formatSimTime(s.estimatedArrival).slice(-5)}`}</span>
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>
        <SettingsPanel key={driver.driverId} driver={driver} />
        <section className="panel">
          <h2>History (this run)</h2>
          {data.history.length === 0 && <p className="hint">No completed routes yet.</p>}
          <ul className="compact">
            {data.history.map((r) => (
              <li key={r.routeId}>
                {r.routeId} · {r.hubId} · {r.stops.length} stops · {fmtKm(r.deadheadKm + r.routeKm)}
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}

/** Shift registration and capacity (EIR-12, FR-DRV-02 – 04). Changes apply from the next wave. */
function SettingsPanel({ driver }: { driver: DriverView['driver'] }) {
  const [capacity, setCapacity] = useState(driver.capacity);
  const [rows, setRows] = useState<ShiftRow[]>(() =>
    DAYS.map((_, i) => {
      const s = driver.shifts.find((x) => x.dayOfWeek === i);
      return s ? { enabled: true, start: s.start, end: s.end } : { enabled: false, start: '09:00', end: '18:00' };
    }),
  );
  const [message, setMessage] = useState<string | null>(null);

  async function save() {
    try {
      await api('/api/driver/settings', {
        method: 'PUT',
        body: {
          capacity,
          shifts: rows.flatMap((r, i) => (r.enabled ? [{ dayOfWeek: i, start: r.start, end: r.end }] : [])),
        },
      });
      setMessage('Saved. Changes apply from the next wave.');
    } catch (e) {
      setMessage((e as Error).message);
    }
  }

  const update = (i: number, patch: Partial<ShiftRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <section className="panel">
      <h2>Shift & capacity</h2>
      <div className="days">
        {rows.map((r, i) => (
          <div className="day" key={DAYS[i]}>
            <label className="inline">
              <input type="checkbox" checked={r.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} /> {DAYS[i]}
            </label>
            <input type="time" value={r.start} disabled={!r.enabled} onChange={(e) => update(i, { start: e.target.value })} />
            <input type="time" value={r.end} disabled={!r.enabled} onChange={(e) => update(i, { end: e.target.value })} />
          </div>
        ))}
      </div>
      <p className="hint">An end time earlier than the start time means the shift crosses midnight.</p>
      <label>
        Capacity (1–30)
        <input type="number" min={1} max={30} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
      </label>
      <button className="primary block" onClick={save}>
        Save
      </button>
      {message && <p className="hint">{message}</p>}
    </section>
  );
}
