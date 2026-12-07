import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.ts';
import { Icon, type IconName } from '../components/Icon.tsx';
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
  const [addrIdx, setAddrIdx] = useState<number | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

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

  async function pick(p: Point, idx: number | null = null) {
    setPlaced(null);
    setError(null);
    setPoint(p);
    setAddrIdx(idx);
    try {
      setPreview(await api<Preview>('/api/public/orders/preview', { body: p }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function reset() {
    setPoint(null);
    setAddrIdx(null);
    setPreview(null);
    setPlaced(null);
    setError(null);
  }

  /** EIR-03: when a delay is expected, the notice is shown in the page and this button is the confirmation */
  async function submit() {
    if (!point || !preview?.ok) return;
    setBusy(true);
    try {
      setPlaced(await api<Placed>('/api/public/orders', { body: { ...point, confirmDelay: true } }));
      setPreview(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!map) return <p className="loading">{error ?? 'Loading map…'}</p>;
  const step = placed ? 3 : preview?.ok ? 2 : 1;

  return (
    <div className="order-layout">
      <section className="card map-card">
        <MapView map={map} size={620} marker={preview?.ok ? preview.location : point} onPick={(p) => pick(p)} />
        <p className="hint" style={{ margin: '10px 4px 0' }}>
          Click the map to choose a delivery point. Scroll to zoom, drag to move. Dashed circles are the delivery zones of each sub-hub.
        </p>
      </section>

      <aside className="panel">
        <div className="steps">
          {['Location', 'Confirm', 'Done'].map((t, i) => (
            <div key={t} className={`step ${step === i + 1 ? 'on' : step > i + 1 ? 'done' : ''}`}>
              <span className="n">{step > i + 1 ? <Icon name="check" size={12} strokeWidth={3} /> : i + 1}</span>
              {t}
            </div>
          ))}
        </div>

        {placed ? (
          <div className="done-card">
            <div className="done-check"><Icon name="check" size={32} strokeWidth={3} /></div>
            <h3 style={{ fontSize: 22, margin: 0 }}>Order placed</h3>
            <p className="muted" style={{ margin: '4px 0 0' }}>Keep this number to track or cancel your order.</p>
            <div className="order-no-box">
              <span className="order-no">{placed.orderNo}</span>
              <button
                className="ghost sm"
                title="Copy order number"
                onClick={() => {
                  void navigator.clipboard?.writeText(placed.orderNo);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="summary" style={{ textAlign: 'left', marginBottom: 16 }}>
              <SummaryRow icon="hub" k="Sub-hub" v={placed.hubId} />
              <SummaryRow icon="clock" k="Expected delivery wave" v={placed.targetWaveLabel} />
            </div>
            <a className="button primary lg block" href={`#/status?no=${placed.orderNo}`}>
              <Icon name="search" /> Track this order
            </a>
            <button className="ghost block" style={{ marginTop: 8 }} onClick={reset}>
              Place another order
            </button>
          </div>
        ) : (
          <>
            <h3 style={{ fontSize: 20, margin: '0 0 4px' }}>Where should we deliver?</h3>
            <p className="hint" style={{ marginTop: 0 }}>Choose on the map or pick a saved address.</p>
            <div className="addr-list">
              {addresses.map((a, i) => (
                <button key={a.label} type="button" className={`addr${addrIdx === i ? ' sel' : ''}`} onClick={() => pick(a.p, i)}>
                  <Icon name="pin" />
                  <span>
                    {a.label}
                    <small>({a.p.x.toFixed(1)}, {a.p.y.toFixed(1)}) km</small>
                  </span>
                </button>
              ))}
            </div>

            {preview && !preview.ok && (
              <div className="callout danger" style={{ marginTop: 14 }}>
                <Icon name="alert" />
                <div><b>We can't deliver here</b>{preview.reason}</div>
              </div>
            )}

            {preview?.ok && (
              <div className="box">
                <div className="summary">
                  <SummaryRow icon="pin" k="Delivery point" v={`(${preview.location.x.toFixed(1)}, ${preview.location.y.toFixed(1)}) km`} />
                  <SummaryRow icon="hub" k="Sub-hub" v={preview.hubId} />
                  <SummaryRow icon="clock" k="Expected delivery wave" v={preview.targetWaveLabel} />
                </div>
                {preview.delayed && (
                  <div className="callout warn" style={{ marginTop: 12 }}>
                    <Icon name="alert" />
                    <div>
                      <b>Your delivery may be delayed</b>
                      Few drivers are expected for this wave. You can still order, or choose another time.
                    </div>
                  </div>
                )}
                <div className="row" style={{ marginTop: 14 }}>
                  <button className="primary lg" style={{ flex: 1 }} onClick={submit} disabled={busy}>
                    {busy ? 'Placing order…' : preview.delayed ? 'Order anyway' : 'Place order'}
                  </button>
                  <button className="lg" onClick={reset}>Cancel</button>
                </div>
              </div>
            )}
          </>
        )}
        {error && (
          <div className="callout danger" style={{ marginTop: 12 }}>
            <Icon name="alert" />
            <div>{error}</div>
          </div>
        )}
      </aside>
    </div>
  );
}

function SummaryRow({ icon, k, v }: { icon: IconName; k: string; v: string }) {
  return (
    <div className="summary-row">
      <span className="ico"><Icon name={icon} size={16} /></span>
      <div>
        <div className="k">{k}</div>
        <div className="v">{v}</div>
      </div>
    </div>
  );
}
