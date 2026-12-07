import { useState } from 'react';
import { validateParams } from '../../../engine/params.ts';
import { formatSimTime } from '../../../engine/time.ts';
import { api, fmtKm, fmtNum, fmtPct, useEventStream } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import { DRIVER_COLORS, MapView, ORDER_COLORS } from '../components/MapView.tsx';
import { DRIVER_STATUS_LABEL, ORDER_STATUS_LABEL, type AdminView, type Point } from '../types.ts';

/** Admin Dashboard (EIR-14 – EIR-19, F7) */
export function AdminDashboard() {
  const { data, connected } = useEventStream<AdminView>('/api/admin/events');
  const [selected, setSelected] = useState<string | null>(null);
  const [addOrderMode, setAddOrderMode] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (!data) return <p className="loading">{connected ? 'Loading…' : 'Connecting…'}</p>;

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      setMessage(ok ?? null);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };

  async function addOrder(p: Point) {
    await run(async () => {
      const r = await api<{ orderNo: string }>('/api/admin/orders', { body: p }); // FR-ADM-01
      setMessage(`Order ${r.orderNo} added.`);
    });
  }

  const selRoute = data.routes.find((r) => r.routeId === selected || r.driverId === selected) ?? null;

  return (
    <div className="two-col">
      <div>
        <ClockBar data={data} connected={connected} />
        <Kpis data={data} />
        <section className="card map-card" style={{ marginTop: 12 }}>
          <MapView
            map={data.map}
            routes={data.routes}
            orders={data.orders}
            drivers={data.drivers}
            animateDrivers={data.clock.running && data.clock.mode === 'simulation'}
            highlightRouteId={selRoute?.routeId ?? null}
            highlightDriverId={selRoute?.driverId ?? (data.drivers.some((d) => d.driverId === selected) ? selected : null)}
            onPick={addOrderMode ? addOrder : undefined}
            onSelectDriver={setSelected}
            size={640}
          />
          <Legend />
          <div className="row" style={{ margin: '6px 4px 0' }}>
            <label className="inline" style={{ margin: 0 }}>
              <input type="checkbox" checked={addOrderMode} onChange={(e) => setAddOrderMode(e.target.checked)} /> Add orders by clicking the map
            </label>
            <span className="spacer" />
            <span className="hint">Click a driver to see its route · scroll to zoom</span>
          </div>
          {message && <p className="hint" style={{ margin: '6px 4px 0' }}>{message}</p>}
        </section>
        {selRoute && (
          <section className="panel" style={{ marginTop: 16 }}>
            <div className="row" style={{ margin: '0 0 8px' }}>
              <h2 style={{ margin: 0, padding: 0, border: 'none' }}>Route {selRoute.routeId}</h2>
              <span className="spacer" />
              <button className="ghost sm" onClick={() => setSelected(null)} aria-label="Close"><Icon name="x" size={15} /></button>
            </div>
            <p>
              Driver {selRoute.driverId} · Sub-hub {selRoute.hubId} · departs {formatSimTime(selRoute.departureTime)} · ends{' '}
              {formatSimTime(selRoute.estimatedEndTime)} · deadhead {fmtKm(selRoute.deadheadKm)} · route {fmtKm(selRoute.routeKm)}
              {selRoute.createdByRegrouping && <span className="badge">regrouped</span>}
            </p>
            <ol className="stops">
              {selRoute.stops.map((s) => (
                <li key={s.orderNo} className={s.delivered ? 'done' : s === selRoute.stops.find((x) => !x.delivered) && selRoute.status === 'departed' ? 'next' : ''}>
                  <span className="num">{s.delivered ? <Icon name="check" size={12} strokeWidth={3} /> : s.sequenceNo}</span>
                  <span className="mono">{s.orderNo}</span>
                  <span className="eta">ETA {formatSimTime(s.estimatedArrival).slice(-5)}</span>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
      <aside>
        <Controls data={data} run={run} />
        <Alerts data={data} />
        <StatsPanel data={data} />
        <section className="panel">
          <h2>Active routes ({data.routes.length})</h2>
          <ul className="compact clickable">
            {data.routes.map((r) => (
              <li key={r.routeId} className={selRoute?.routeId === r.routeId ? 'sel' : ''} onClick={() => setSelected(r.routeId)}>
                {r.routeId} · {r.driverId} · {r.hubId} · {r.stops.length} stops · {r.status}
              </li>
            ))}
          </ul>
        </section>
        <DriversPanel data={data} run={run} selectedId={selRoute?.driverId ?? selected} onSelect={setSelected} />
        <ParamsPanel data={data} run={run} />
        <WavesPanel data={data} />
      </aside>
    </div>
  );
}

type RunFn = (fn: () => Promise<unknown>, ok?: string) => Promise<void>;

function ClockBar({ data, connected }: { data: AdminView; connected: boolean }) {
  const c = data.clock;
  return (
    <div className="statusbar">
      <b>{c.label}</b>
      <span className={`live${connected ? '' : ' off'}`}>{connected ? 'LIVE' : 'Reconnecting'}</span>
      <span className="pill"><Icon name="clock" size={14} /> Next wave in {Math.max(0, Math.round(c.minutesToNextWave))} min</span>
      <span className="pill">{c.running ? `Running ${c.speed}×` : 'Paused'} · {c.mode} mode</span>
    </div>
  );
}

/** Key numbers at a glance (FR-ADM-03) */
function Kpis({ data }: { data: AdminView }) {
  const s = data.stats;
  const active = data.drivers.filter((d) => d.status !== 'off_duty').length;
  return (
    <div className="kpis">
      <div className="kpi"><div className="label">Delivered</div><div className="value">{s.ordersDelivered}</div><div className="sub">{data.orders.length} active orders</div></div>
      <div className="kpi"><div className="label">Drivers on duty</div><div className="value">{active}<span className="muted" style={{ fontSize: 14 }}> / {data.drivers.length}</span></div><div className="sub">{data.routes.length} active routes</div></div>
      <div className="kpi"><div className="label">Saved vs baseline</div><div className="value">{s.savedPercent === null ? '–' : `${s.savedPercent.toFixed(0)}%`}</div><div className="sub">{fmtKm(s.totalKm)} driven</div></div>
      <div className={`kpi${s.stalledOrders > 0 ? ' alert' : ''}`}><div className="label">Stalled orders</div><div className="value">{s.stalledOrders}</div><div className="sub">carry-over waves {fmtPct(s.wavesWithCarryOverShare)}</div></div>
    </div>
  );
}

function Legend() {
  return (
    <div className="legend">
      {Object.entries(ORDER_COLORS).slice(1, 6).map(([k, v]) => (
          <span key={k}><i style={k === 'in_transit' ? { border: `2px solid ${v}` } : { background: v }} />{ORDER_STATUS_LABEL[k]}</span>
      ))}
      <span><i style={{ border: '2px solid', borderRadius: 0 }} />Last route stop</span>
      {Object.entries(DRIVER_COLORS).slice(1).map(([k, v]) => (
        <span key={k}><i className="tri" style={{ background: v }} />{DRIVER_STATUS_LABEL[k]}</span>
      ))}
    </div>
  );
}

/** Simulation controls (EIR-18, FR-SIM-01) */
function Controls({ data, run }: { data: AdminView; run: RunFn }) {
  const [seed, setSeed] = useState(String(data.clock.seed));
  const sim = (body: Record<string, unknown>) => run(() => api('/api/admin/sim', { body }));
  return (
    <section className="panel">
      <h2>Simulation</h2>
      <div className="row">
        {data.clock.running ? <button onClick={() => sim({ action: 'pause' })}><Icon name="pause" size={15} /> Pause</button> : <button className="primary" onClick={() => sim({ action: data.clock.now > 0 ? 'resume' : 'start' })}><Icon name="play" size={15} /> {data.clock.now > 0 ? 'Resume' : 'Start'}</button>}
        <button
          className="danger"
          onClick={() => window.confirm('Reset the run? All orders and routes of this run will be deleted.') && sim({ action: 'reset', seed: Number(seed) })}
        >
          <Icon name="reset" size={15} /> Reset
        </button>
        <a className="button" href="/api/admin/stats.csv"><Icon name="download" size={15} /> CSV</a>
      </div>
      <div className="row">
        <label className="inline">
          Speed
          <select value={data.clock.speed} disabled={data.clock.mode === 'manual'} onChange={(e) => sim({ action: 'speed', speed: Number(e.target.value) })}>
            {[1, 10, 30, 60, 120, 300, 600].map((s) => (
              <option key={s} value={s}>{s}×</option>
            ))}
          </select>
        </label>
        <label className="inline">
          Mode
          <select value={data.clock.mode} onChange={(e) => sim({ action: 'mode', mode: e.target.value })}>
            <option value="simulation">Simulation</option>
            <option value="manual">Manual</option>
          </select>
        </label>
        <label className="inline">
          Seed
          <input className="short" value={seed} onChange={(e) => setSeed(e.target.value)} />
        </label>
      </div>
      <p className="hint">The seed is applied on Reset.</p>
    </section>
  );
}

function Alerts({ data }: { data: AdminView }) {
  if (data.alerts.length === 0) return null;
  return (
    <section className="panel" style={{ borderColor: 'var(--danger)' }}>
      <h2 style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}><Icon name="bell" size={15} /> Alerts <span className="badge danger">{data.alerts.length}</span></h2>
      <ul className="compact alerts">
        {data.alerts.slice(0, 8).map((a, i) => (
          <li key={i}>
            {formatSimTime(a.timestamp)} · {a.type} · {a.entity} · {a.details}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Statistics (FR-ADM-03, EIR-17) */
function StatsPanel({ data }: { data: AdminView }) {
  const s = data.stats;
  const rows: Array<[string, string]> = [
    ['Total distance', `${fmtKm(s.totalKm)} (deadhead ${fmtKm(s.deadheadKm)})`],
    ['Baseline distance', fmtKm(s.baselineKm)],
    ['Saved vs baseline', s.savedPercent === null ? '–' : `${s.savedPercent.toFixed(1)}%`],
    ['Avg orders / route', fmtNum(s.avgOrdersPerRoute)],
    ['Delivered', String(s.ordersDelivered)],
    ['Avg order → delivery', s.avgOrderToDeliveryMin === null ? '–' : `${s.avgOrderToDeliveryMin.toFixed(0)} min`],
    ['Carried-over orders', `${s.carriedOverOrders} (${fmtPct(s.carriedOverShare)})`],
    ['Waves with carry-over', `${s.wavesWithCarryOver} / ${s.wavesTotal} (${fmtPct(s.wavesWithCarryOverShare)})`],
    ['Driver utilization', fmtPct(s.driverUtilization)],
    ['Cancelled / rejected', `${s.ordersCancelled} / ${s.ordersRejected}`],
    ['Stalled now', String(s.stalledOrders)],
  ];
  return (
    <section className="panel">
      <h2>Statistics (cumulative)</h2>
      <table className="kv">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}><th>{k}</th><td>{v}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Driver management (FR-DRV-01) */
function DriversPanel({ data, run, selectedId, onSelect }: { data: AdminView; run: RunFn; selectedId: string | null; onSelect: (id: string) => void }) {
  const [form, setForm] = useState({ driverId: '', name: '', password: '', capacity: 10 });
  return (
    <section className="panel">
      <h2>Drivers</h2>
      <div className="scroll">
      <table className="compact clickable">
        <tbody>
          {data.drivers.map((d) => (
            <tr key={d.driverId} className={selectedId === d.driverId ? 'sel' : ''} onClick={() => onSelect(d.driverId)}>
              <td>{d.driverId}</td>
              <td>
                <span className="pill" style={{ padding: '1px 8px', fontSize: 12 }}>
                  <span className="dot" style={{ color: DRIVER_COLORS[d.status] }} />
                  {DRIVER_STATUS_LABEL[d.status]}
                </span>
              </td>
              <td>cap {d.capacity}</td>
              <td>
                <button
                  className="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    run(() => api(`/api/admin/drivers/${d.driverId}`, { method: 'PATCH', body: { active: !d.active } }));
                  }}
                >
                  {d.active ? 'Deactivate' : 'Activate'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api('/api/admin/drivers', { body: form }), `Driver ${form.driverId} added. Shifts can be set in the Driver Console.`);
        }}
      >
        <input className="short" placeholder="ID" value={form.driverId} onChange={(e) => setForm({ ...form, driverId: e.target.value })} />
        <input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input type="password" placeholder="Initial password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <input className="short" type="number" min={1} max={30} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })} />
        <button>Add driver</button>
      </form>
    </section>
  );
}

/** Parameter editor (FR-ADM-02, EIR-18). Out-of-range values are rejected by the server. */
function ParamsPanel({ data, run }: { data: AdminView; run: RunFn }) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const changes = Object.fromEntries(Object.entries(draft).map(([key, raw]) => [key, raw === '' ? NaN : Number(raw)]));
  const errors = validateParams({ ...data.params, ...changes });
  return (
    <section className="panel">
      <h2>Parameters</h2>
      <table className="compact">
        <tbody>
          {data.paramSpecs.map((p) => (
            <tr key={p.key}>
              <td>{p.label}</td>
              <td>
                <input
                  className="short"
                  aria-label={p.label}
                  inputMode={p.integer ? 'numeric' : 'decimal'}
                  value={draft[p.key] ?? String(data.params[p.key])}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const format = p.integer ? /^\d*$/ : /^\d*\.?\d*$/;
                    if (format.test(raw)) setDraft({ ...draft, [p.key]: raw });
                  }}
                />
              </td>
              <td className="hint">
                {p.unit} ({p.min}–{p.max})
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {errors.map(error => <p className="error" key={error}>{error}</p>)}
      <button
        className="primary"
        disabled={errors.length > 0}
        onClick={() =>
          run(async () => {
            await api('/api/admin/params', { method: 'PUT', body: changes });
            setDraft({});
          }, 'Saved. Changes apply from the next wave.')
        }
      >
        Save parameters
      </button>
    </section>
  );
}

function WavesPanel({ data }: { data: AdminView }) {
  return (
    <section className="panel">
      <h2>Recent waves</h2>
      <div className="scroll">
      <table className="compact">
        <thead>
          <tr><th>Wave</th><th>Time</th><th>Eligible</th><th>Assigned</th><th>Carried</th><th>Drivers used</th><th>Orders/route</th><th>km</th><th>ms</th></tr>
        </thead>
        <tbody>
          {data.waves.map((w) => (
            <tr key={w.waveId}>
              <td>{w.waveId}{w.usedFallback && ' *'}</td>
              <td>{formatSimTime(w.waveTime)}</td>
              <td>{w.eligibleCount}</td>
              <td>{w.assignedCount}</td>
              <td>{w.carriedOverCount}</td>
              <td>{w.routesCount}/{w.availableDrivers}</td>
              <td>{w.routesCount ? (w.assignedCount / w.routesCount).toFixed(1) : '–'}</td>
              <td>{(w.plannedDeadheadKm + w.plannedRouteKm).toFixed(1)}</td>
              <td>{w.planningDurationMs}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </section>
  );
}
