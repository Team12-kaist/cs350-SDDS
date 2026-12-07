import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { DriverRow, MapInfo, OrderView, Point, RouteView } from '../types.ts';
import { Icon } from './Icon.tsx';

export const ORDER_COLORS: Record<string, string> = {
  received: '#adb5bd',
  in_transit: '#adb5bd',
  at_subhub: '#f59f00',
  assigned: '#228be6',
  out_for_delivery: '#12b886',
  delivered: '#ced4da',
  cancelled: '#ced4da',
};

export const DRIVER_COLORS: Record<string, string> = {
  off_duty: '#adb5bd',
  idle: '#228be6',
  heading_to_hub: '#7950f2',
  loading: '#fd7e14',
  delivering: '#12b886',
};

const ROUTE_PALETTE = ['#228be6', '#e64980', '#12b886', '#7950f2', '#fd7e14', '#15aabf', '#be4bdb', '#82c91e', '#4c6ef5', '#f59f00'];
const HUB_COLORS = ['#228be6', '#e64980', '#12b886', '#7950f2', '#fd7e14'];
const FONT = "'Inter Variable', system-ui, sans-serif";

type DriverMark = Pick<DriverRow, 'driverId' | 'status' | 'location'>;

interface Props {
  map: MapInfo;
  routes?: RouteView[];
  orders?: OrderView[];
  drivers?: DriverMark[];
  highlightRouteId?: string | null;
  highlightDriverId?: string | null;
  /** Ring marker (e.g. the point picked on the Order page) */
  marker?: Point | null;
  /** Delivery destination pin (Order status page) */
  destination?: Point | null;
  /** Points the view zooms to when they first appear or change (e.g. sub-hub + destination) */
  focus?: Point[];
  /** Click on the map (not a drag) returns the clicked position in km */
  onPick?: (p: Point) => void;
  /** Click on a driver marker */
  onSelectDriver?: (driverId: string) => void;
  /** Width of the map in CSS pixels */
  size?: number;
}

// ───────────── Smooth driver movement (EIR-10) ─────────────
// The server sends positions about every 500 ms. At high simulation speed a driver moves several
// kilometres between two updates. Instead of jumping, each marker moves over the measured update
// interval along the road it actually drives: its route polyline when it is on its route, otherwise
// an L-shaped path along the road grid.

interface Track {
  pts: Point[];
  cum: number[]; // cumulative length at each point
  start: number; // performance.now()
  dur: number; // ms
}
const MIN_ANIM_MS = 100;
const MAX_ANIM_MS = 2000;
const SNAP_KM = 8; // longer jumps (e.g. after Reset) are not animated
const ON_PATH_KM = 0.05;

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function makeTrack(pts: Point[], start: number, dur: number): Track {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  return { pts, cum, start, dur };
}

function pointAtLen(pts: Point[], cum: number[], s: number): Point {
  if (s <= 0 || pts.length === 1) return pts[0];
  for (let i = 1; i < pts.length; i++) {
    if (s <= cum[i]) {
      const seg = cum[i] - cum[i - 1];
      const t = seg === 0 ? 0 : (s - cum[i - 1]) / seg;
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t };
    }
  }
  return pts[pts.length - 1];
}

function trackPos(t: Track, now: number): Point {
  const total = t.cum[t.cum.length - 1];
  const k = t.dur <= 0 ? 1 : Math.min(1, Math.max(0, (now - t.start) / t.dur));
  return pointAtLen(t.pts, t.cum, total * k);
}

/** Nearest position on the polyline at arc length ≥ minS */
function project(p: Point, pts: Point[], cum: number[], minS: number): { s: number; d: number } {
  let best = { s: -1, d: Infinity };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = cum[i] - cum[i - 1];
    const t = len === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len)));
    let s = cum[i - 1] + t * len;
    if (s < minS) {
      if (cum[i] < minS) continue;
      s = minS;
    }
    const q = pointAtLen(pts, cum, s);
    const d = dist(p, q);
    if (d < best.d - 1e-9) best = { s, d };
  }
  return best;
}

function onRoad(v: number, spacing: number) {
  const r = v / spacing;
  return Math.abs(r - Math.round(r)) < 1e-3;
}

/** Path a → b along the roads the driver uses */
function roadPath(a: Point, b: Point, poly: Point[] | undefined, spacing: number): Point[] {
  if (poly && poly.length > 1) {
    const cum = [0];
    for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + dist(poly[i - 1], poly[i]));
    const pa = project(a, poly, cum, 0);
    if (pa.d < ON_PATH_KM) {
      const pb = project(b, poly, cum, pa.s);
      if (pb.d < ON_PATH_KM) {
        const out = [pointAtLen(poly, cum, pa.s)];
        for (let i = 0; i < poly.length; i++) if (cum[i] > pa.s && cum[i] < pb.s) out.push(poly[i]);
        out.push(pointAtLen(poly, cum, pb.s));
        return out;
      }
    }
  }
  if (Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.y - b.y) < 1e-6) return [a, b];
  if (onRoad(a.y, spacing) && onRoad(b.x, spacing)) return [a, { x: b.x, y: a.y }, b];
  if (onRoad(a.x, spacing) && onRoad(b.y, spacing)) return [a, { x: a.x, y: b.y }, b];
  return [a, b];
}

// ───────────── View (pan / zoom) ─────────────
interface View {
  k: number; // zoom factor, 1 = whole map
  tx: number; // translation in CSS px
  ty: number;
}
const MAX_ZOOM = 8;

/**
 * Virtual map: road grid, service zones, sub-hubs, orders, routes and drivers (EIR-01, EIR-10, EIR-15).
 * Coordinates are in km; (0,0) is the top-left corner. Scroll to zoom, drag to pan.
 */
export function MapView(props: Props) {
  const { map, onPick, onSelectDriver, size = 600 } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const base = size / Math.max(map.widthKm, map.heightKm); // px per km at zoom 1
  const cssW = map.widthKm * base;
  const cssH = map.heightKm * base;

  const propsRef = useRef(props);
  propsRef.current = props;
  const dirty = useRef(true);
  const view = useRef<View>({ k: 1, tx: 0, ty: 0 });
  const [zoomLabel, setZoomLabel] = useState(1);
  const tracks = useRef(new Map<string, Track>());
  const lastChange = useRef(0);
  const interval = useRef(500);
  const drawnDrivers = useRef(new Map<string, { x: number; y: number }>()); // screen px, for clicks

  // ── View helpers ──
  const clampView = (v: View): View => {
    const w = cssW * v.k;
    const h = cssH * v.k;
    return { k: v.k, tx: Math.min(0, Math.max(cssW - w, v.tx)), ty: Math.min(0, Math.max(cssH - h, v.ty)) };
  };
  const setView = (v: View) => {
    view.current = clampView(v);
    dirty.current = true;
    setZoomLabel(Math.round(view.current.k * 10) / 10);
  };
  const zoomAt = (factor: number, mx: number, my: number) => {
    const v = view.current;
    const k = Math.min(MAX_ZOOM, Math.max(1, v.k * factor));
    const r = k / v.k;
    setView({ k, tx: mx - (mx - v.tx) * r, ty: my - (my - v.ty) * r });
  };
  const fitTo = (pts: Point[] | undefined) => {
    if (!pts || pts.length === 0) return setView({ k: 1, tx: 0, ty: 0 });
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const pad = 1.2; // km
    const bw = Math.max(...xs) - Math.min(...xs) + pad * 2;
    const bh = Math.max(...ys) - Math.min(...ys) + pad * 2;
    const k = Math.min(4, Math.max(1, Math.min(map.widthKm / bw, map.heightKm / bh)));
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
    const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    setView({ k, tx: cssW / 2 - cx * base * k, ty: cssH / 2 - cy * base * k });
  };

  // Zoom to the focus points when they change
  const focusKey = props.focus?.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(';') ?? '';
  useEffect(() => {
    fitTo(props.focus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, size]);

  // Any prop change → redraw
  useEffect(() => {
    dirty.current = true;
  });

  // ── New driver positions → start movements ──
  const drivers = props.drivers;
  useEffect(() => {
    const list = drivers ?? [];
    const now = performance.now();
    const old = tracks.current;
    const target = (t: Track) => t.pts[t.pts.length - 1];
    const changed =
      list.length !== old.size ||
      list.some((d) => {
        const t = old.get(d.driverId);
        return !t || target(t).x !== d.location.x || target(t).y !== d.location.y;
      });
    if (!changed) return; // re-render without new data

    const dt = now - lastChange.current;
    if (lastChange.current && dt < MAX_ANIM_MS * 2) interval.current = Math.min(MAX_ANIM_MS, Math.max(MIN_ANIM_MS, dt));
    lastChange.current = now;

    const routes = propsRef.current.routes ?? [];
    const next = new Map<string, Track>();
    for (const d of list) {
      const t = old.get(d.driverId);
      if (t && target(t).x === d.location.x && target(t).y === d.location.y) {
        next.set(d.driverId, t); // same target: keep the running movement
        continue;
      }
      const cur = t ? trackPos(t, now) : d.location;
      if (!t || d.status === 'off_duty' || dist(cur, d.location) > SNAP_KM) {
        next.set(d.driverId, makeTrack([d.location], now, 0));
        continue;
      }
      const poly = routes.find((r) => r.driverId === d.driverId)?.polyline;
      const path = roadPath(cur, d.location, poly, map.roadSpacingKm);
      const tr = makeTrack(path, now, interval.current);
      next.set(d.driverId, tr.cum[tr.cum.length - 1] > SNAP_KM ? makeTrack([d.location], now, 0) : tr);
    }
    tracks.current = next;
    dirty.current = true;
  }, [drivers, map.roadSpacingKm]);

  // ── Canvas size ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    view.current = clampView(view.current);
    dirty.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cssW, cssH]);

  // ── Wheel zoom (non-passive so the page does not scroll) ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const rect = canvas.getBoundingClientRect();
      zoomAt(Math.exp(-ev.deltaY * 0.0015), ev.clientX - rect.left, ev.clientY - rect.top);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  });

  // ── Draw loop ──
  useEffect(() => {
    let raf = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      let moving = false;
      for (const t of tracks.current.values()) if (now < t.start + t.dur) moving = true;
      if (!dirty.current && !moving) return;
      dirty.current = false;
      draw(now);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cssW, cssH]);

  function draw(now: number) {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const p = propsRef.current;
    const map = p.map;
    const { routes = [], orders = [], drivers: drv = [], highlightRouteId, highlightDriverId, marker, destination } = p;
    const dpr = canvas.width / cssW;
    const { k, tx, ty } = view.current;
    const s = base * k;
    const X = (v: number) => v * s + tx;
    const Y = (v: number) => v * s + ty;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background and road grid
    ctx.fillStyle = '#f8fafb';
    ctx.fillRect(0, 0, cssW, cssH);
    const nX = Math.round(map.widthKm / map.roadSpacingKm);
    const nY = Math.round(map.heightKm / map.roadSpacingKm);
    for (let i = 0; i <= nX; i++) {
      const major = i % 4 === 0;
      ctx.strokeStyle = major ? '#dfe4ea' : '#eceff3';
      ctx.lineWidth = major ? 2 : 1;
      const x = Math.round(X(i * map.roadSpacingKm)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, Y(0));
      ctx.lineTo(x, Y(map.heightKm));
      ctx.stroke();
    }
    for (let i = 0; i <= nY; i++) {
      const major = i % 4 === 0;
      ctx.strokeStyle = major ? '#dfe4ea' : '#eceff3';
      ctx.lineWidth = major ? 2 : 1;
      const y = Math.round(Y(i * map.roadSpacingKm)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(X(0), y);
      ctx.lineTo(X(map.widthKm), y);
      ctx.stroke();
    }

    // Service zones
    map.hubs.forEach((h, i) => {
      const c = HUB_COLORS[i % HUB_COLORS.length];
      ctx.fillStyle = c + '10';
      ctx.strokeStyle = c + '55';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(X(h.location.x), Y(h.location.y), h.zoneRadiusKm * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    });

    // Routes (highlighted one on top)
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const ordered = routes.map((r, i) => ({ r, i })).sort((a, b) => Number(a.r.routeId === highlightRouteId) - Number(b.r.routeId === highlightRouteId));
    for (const { r, i } of ordered) {
      const hl = highlightRouteId === r.routeId;
      const c = ROUTE_PALETTE[i % ROUTE_PALETTE.length];
      ctx.beginPath();
      r.polyline.forEach((q, j) => (j === 0 ? ctx.moveTo(X(q.x), Y(q.y)) : ctx.lineTo(X(q.x), Y(q.y))));
      if (hl) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 8;
        ctx.stroke();
      }
      ctx.strokeStyle = c + (highlightRouteId && !hl ? '33' : 'd0');
      ctx.lineWidth = hl ? 5 : 3;
      ctx.stroke();
    }

    // Orders
    for (const o of orders) {
      ctx.beginPath();
      ctx.arc(X(o.location.x), Y(o.location.y), o.stalled ? 5.5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = ORDER_COLORS[o.status] ?? '#000';
      ctx.fill();
      ctx.lineWidth = o.stalled ? 2.5 : 1.5;
      ctx.strokeStyle = o.stalled ? '#f03e3e' : '#ffffff';
      ctx.stroke();
    }

    // Sub-hubs
    map.hubs.forEach((h, i) => {
      const c = HUB_COLORS[i % HUB_COLORS.length];
      const x = X(h.location.x);
      const y = Y(h.location.y);
      ctx.shadowColor = 'rgba(16,24,40,0.18)';
      ctx.shadowBlur = 6;
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.roundRect(x - 10, y - 10, 20, 20, 6);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#fff';
      ctx.font = `700 11px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('H', x, y + 0.5);
      label(ctx, h.hubId, x + 14, y - 12, '#1a1d21');
    });

    // Destination pin
    if (destination) {
      const x = X(destination.x);
      const y = Y(destination.y);
      ctx.shadowColor = 'rgba(16,24,40,0.25)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#f03e3e';
      ctx.beginPath();
      ctx.arc(x, y - 18, 10, Math.PI * 0.85, Math.PI * 2.15);
      ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x, y - 18, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Drivers (interpolated positions)
    const pos = new Map<string, { x: number; y: number }>();
    for (const d of drv) {
      if (d.status === 'off_duty') continue;
      const t = tracks.current.get(d.driverId);
      const w = t ? trackPos(t, now) : d.location;
      const x = X(w.x);
      const y = Y(w.y);
      pos.set(d.driverId, { x, y });
      const hl = highlightDriverId === d.driverId;
      if (hl) {
        ctx.fillStyle = 'rgba(18,184,134,0.18)';
        ctx.beginPath();
        ctx.arc(x, y, 18, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowColor = 'rgba(16,24,40,0.3)';
      ctx.shadowBlur = 6;
      ctx.fillStyle = DRIVER_COLORS[d.status] ?? '#000';
      ctx.beginPath();
      ctx.arc(x, y, hl ? 10 : 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      label(ctx, d.driverId, x + (hl ? 14 : 12), y, hl ? '#1a1d21' : '#495057', hl);
    }
    drawnDrivers.current = pos;

    if (marker) {
      const x = X(marker.x);
      const y = Y(marker.y);
      ctx.strokeStyle = '#12b886';
      ctx.lineWidth = 3;
      ctx.fillStyle = 'rgba(18,184,134,0.15)';
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#12b886';
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ── Pointer: drag to pan, click to pick or select ──
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
  const local = (ev: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  };
  const toKm = (m: { x: number; y: number }): Point => {
    const { k, tx, ty } = view.current;
    return { x: (m.x - tx) / (base * k), y: (m.y - ty) / (base * k) };
  };
  const driverAt = (m: { x: number; y: number }) => {
    let best: string | null = null;
    let bestD = 14;
    for (const [id, q] of drawnDrivers.current) {
      const d = Math.hypot(q.x - m.x, q.y - m.y);
      if (d <= bestD) [best, bestD] = [id, d];
    }
    return best;
  };

  return (
    <div className="map-wrap" style={{ width: cssW, height: cssH }}>
      <canvas
        ref={canvasRef}
        className="map"
        style={{ width: cssW, height: cssH, cursor: onPick ? 'crosshair' : 'grab' }}
        onPointerDown={(ev) => {
          const m = local(ev);
          drag.current = { ...m, tx: view.current.tx, ty: view.current.ty, moved: false };
          ev.currentTarget.setPointerCapture(ev.pointerId);
        }}
        onPointerMove={(ev) => {
          const m = local(ev);
          const d = drag.current;
          if (d) {
            if (!d.moved && Math.hypot(m.x - d.x, m.y - d.y) > 4) d.moved = true;
            if (d.moved) {
              ev.currentTarget.style.cursor = 'grabbing';
              setView({ k: view.current.k, tx: d.tx + (m.x - d.x), ty: d.ty + (m.y - d.y) });
            }
            return;
          }
          if (!onPick) ev.currentTarget.style.cursor = onSelectDriver && driverAt(m) ? 'pointer' : 'grab';
        }}
        onPointerUp={(ev) => {
          const d = drag.current;
          drag.current = null;
          ev.currentTarget.style.cursor = onPick ? 'crosshair' : 'grab';
          if (!d || d.moved) return;
          const m = local(ev);
          if (onPick) return onPick(toKm(m));
          const id = onSelectDriver ? driverAt(m) : null;
          if (id) onSelectDriver?.(id);
        }}
        onDoubleClick={(ev) => {
          const rect = ev.currentTarget.getBoundingClientRect();
          zoomAt(2, ev.clientX - rect.left, ev.clientY - rect.top);
        }}
      />
      <div className="map-controls">
        <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => zoomAt(1.5, cssW / 2, cssH / 2)}>
          <Icon name="plus" size={16} />
        </button>
        <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.5, cssW / 2, cssH / 2)}>
          <Icon name="minus" size={16} />
        </button>
        <button type="button" title="Reset view" aria-label="Reset view" onClick={() => fitTo(props.focus)}>
          <Icon name="fit" size={16} />
        </button>
      </div>
      {zoomLabel > 1 && <span className="map-zoom">{zoomLabel.toFixed(1)}× · drag to move</span>}
    </div>
  );
}

/** Small text label with a white halo so it stays readable over roads and routes */
function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, bold = false) {
  ctx.font = `${bold ? 700 : 600} 11px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}
