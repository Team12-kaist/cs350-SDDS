import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.ts';
import { MapView } from '../components/MapView.tsx';
import type { MapInfo, Point } from '../types.ts';

type Preview =
  | { ok: false; reason: string }
  | { ok: true; location: Point; hubId: string; delayed: boolean; targetWaveLabel: string };

type Placed = { orderNo: string; hubId: string; targetWaveLabel: string; delayed: boolean };

/** Order Entry Page (EIR-01 – EIR-04). No customer login. */
export function OrderPage() {
  const [map, setMap] = useState<MapInfo | null>(null);
  const [point, setPoint] = useState<Point | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<MapInfo>('/api/public/map').then(setMap).catch((e: Error) => setError(e.message));
  }, []);

  /** A few virtual addresses so the user can pick from a list instead of the map (EIR-01) */
  const addresses = useMemo(() => {
    if (!map) return [];
    const list: Array<{ label: string; p: Point }> = [];
    map.hubs.forEach((h) => {
      [[1, 0.5], [-1.5, 1], [0.5, -2], [2, 2]].forEach(([dx, dy], i) => {
        list.push({ label: `${h.name} area – address ${i + 1}`, p: { x: h.location.x + dx, y: h.location.y + dy } });
      });
    });
    return list;
  }, [map]);

  async function pick(p: Point) {
    setPlaced(null);
    setError(null);
    setPoint(p);
    try {
      setPreview(await api<Preview>('/api/public/orders/preview', { body: p }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function submit() {
    if (!point || !preview?.ok) return;
    if (preview.delayed && !window.confirm('Delivery may be delayed because drivers are short at the expected wave. Place the order anyway?')) {
      return; // EIR-03: the user can cancel before submission
    }
    try {
      setPlaced(await api<Placed>('/api/public/orders', { body: { ...point, confirmDelay: true } }));
      setPreview(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!map) return <p>{error ?? 'Loading map…'}</p>;
  return (
    <div className="two-col">
      <div>
        <p className="hint">Click a delivery point on the map, or choose an address from the list.</p>
        <MapView map={map} marker={preview?.ok ? preview.location : point} onPick={pick} />
      </div>
      <aside className="panel">
        <h2>Place an order</h2>
        <label>
          Virtual address
          <select value="" onChange={(e) => e.target.value && pick(addresses[Number(e.target.value)].p)}>
            <option value="">Select…</option>
            {addresses.map((a, i) => (
              <option key={a.label} value={i}>
                {a.label}
              </option>
            ))}
          </select>
        </label>

        {preview && !preview.ok && <p className="error">{preview.reason}</p>}
        {preview?.ok && (
          <div className="box">
            <p>
              Location: ({preview.location.x.toFixed(1)} km, {preview.location.y.toFixed(1)} km)
              <br />
              Sub-hub: <b>{preview.hubId}</b>, expected wave: <b>{preview.targetWaveLabel}</b>
            </p>
            {preview.delayed && <p className="warn">⚠ Delivery may be delayed (driver shortage expected).</p>}
            <button className="primary" onClick={submit}>
              Submit order
            </button>
          </div>
        )}
        {placed && (
          <div className="box success">
            <p>
              Order placed. Your order number is
              <br />
              <span className="order-no">{placed.orderNo}</span>
            </p>
            <p>Expected wave: {placed.targetWaveLabel}</p>
            <a href={`#/status?no=${placed.orderNo}`}>Check order status →</a>
          </div>
        )}
        {error && <p className="error">{error}</p>}
      </aside>
    </div>
  );
}
