import { useEffect, useRef, useState } from 'react';
import { positionOnRoute, routeMotion } from './driverMotion.ts';
import type { DriverRow, MapInfo, OrderView, Point, RouteView } from '../types.ts';

export const ORDER_COLORS: Record<string, string> = {
  received: '#94a3b8',
  in_transit: '#94a3b8',
  at_subhub: '#f59e0b',
  assigned: '#3b82f6',
  out_for_delivery: '#16a34a',
  delivered: '#d1d5db',
  cancelled: '#d1d5db',
};

export const DRIVER_COLORS: Record<string, string> = {
  off_duty: '#9ca3af',
  idle: '#2563eb',
  heading_to_hub: '#a855f7',
  loading: '#f97316',
  delivering: '#16a34a',
};

const ROUTE_PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#be185d', '#4d7c0f', '#7c3aed', '#b45309'];
const HUB_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c'];

interface Props {
  map: MapInfo;
  routes?: RouteView[];
  orders?: OrderView[];
  drivers?: Array<Pick<DriverRow, 'driverId' | 'status' | 'location'>>;
  highlightRouteId?: string | null;
  marker?: Point | null;
  onPick?: (p: Point) => void;
  size?: number;
  animateDrivers?: boolean;
  /** Ring around this driver (selected on the Admin dashboard, or the logged-in driver) */
  highlightDriverId?: string | null;
  /** Delivery destination pin (Order status page) */
  destination?: Point | null;
  /** Points the view zooms to when they first appear or change (e.g. sub-hub + destination) */
  focus?: Point[];
  /** Click on a driver marker (not a drag) */
  onSelectDriver?: (driverId: string) => void;
}

/**
 * Virtual map: road grid, service zones, sub-hubs, orders, routes and drivers (EIR-01, EIR-15).
 * Coordinates are in km; (0,0) is the top-left corner.
 */
export function MapView({ map, routes = [], orders = [], drivers = [], highlightRouteId, marker, onPick, size = 600, animateDrivers = false, highlightDriverId, destination, focus, onSelectDriver }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scale = size / Math.max(map.widthKm, map.heightKm);

  const width = map.widthKm * scale;
  const height = map.heightKm * scale;
  const [view, setView] = useState({ x: 0, y: 0, zoom: 1 });
  const drag = useRef<{ id: number; start: Point; origin: Point; moved: boolean } | null>(null);

  function zoomAt(factor: number, anchor = { x: width / 2, y: height / 2 }) {
    setView(v => {
      const zoom = clamp(v.zoom * factor, 1, 8);
      return {
        zoom,
        x: clamp(v.x + anchor.x / v.zoom - anchor.x / zoom, 0, width - width / zoom),
        y: clamp(v.y + anchor.y / v.zoom - anchor.y / zoom, 0, height - height / zoom),
      };
    });
  }

  // Zoom to the focus points when they change (e.g. sub-hub + destination on the Order status page)
  const focusKey = focus?.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(';') ?? '';
  useEffect(() => {
    if (!focus || focus.length === 0) return setView({ x: 0, y: 0, zoom: 1 });
    const xs = focus.map((p) => p.x);
    const ys = focus.map((p) => p.y);
    const pad = 1.2; // km
    const zoom = clamp(Math.min(map.widthKm / (Math.max(...xs) - Math.min(...xs) + pad * 2), map.heightKm / (Math.max(...ys) - Math.min(...ys) + pad * 2)), 1, 4);
    const cx = ((Math.max(...xs) + Math.min(...xs)) / 2) * scale;
    const cy = ((Math.max(...ys) + Math.min(...ys)) / 2) * scale;
    setView({ zoom, x: clamp(cx - width / zoom / 2, 0, width - width / zoom), y: clamp(cy - height / zoom / 2, 0, height - height / zoom) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, scale]);

  // Mouse wheel zooms around the cursor (non-passive listener so the page does not scroll)
  const surface = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      zoomAt(Math.exp(-ev.deltaY * 0.0015), localPoint(ev.clientX, ev.clientY));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  /** Driver under a click, within 14 screen px */
  function driverAt(p: Point): string | null {
    let best: string | null = null;
    let bestD = 14;
    for (const d of drivers) {
      if (d.status === 'off_duty') continue;
      const dist = Math.hypot((d.location.x * scale - view.x) * view.zoom - p.x, (d.location.y * scale - view.y) * view.zoom - p.y);
      if (dist <= bestD) [best, bestD] = [d.driverId, dist];
    }
    return best;
  }

  function localPoint(clientX: number, clientY: number) {
    const rect = ref.current!.getBoundingClientRect();
    return { x: (clientX - rect.left) * width / rect.width, y: (clientY - rect.top) * height / rect.height };
  }

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr * view.zoom, dpr * view.zoom);
    ctx.translate(-view.x, -view.y);
    const px = (v: number) => v * scale;
    const u = 1 / view.zoom; // one screen pixel in drawing units, so sizes stay the same when zoomed

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, px(map.widthKm), px(map.heightKm));

    // Road grid
    ctx.strokeStyle = '#eef0f3';
    ctx.lineWidth = u;
    for (let v = 0; v <= map.widthKm + 1e-9; v += map.roadSpacingKm) {
      ctx.beginPath();
      ctx.moveTo(px(v) + 0.5, 0);
      ctx.lineTo(px(v) + 0.5, px(map.heightKm));
      ctx.stroke();
    }
    for (let v = 0; v <= map.heightKm + 1e-9; v += map.roadSpacingKm) {
      ctx.beginPath();
      ctx.moveTo(0, px(v) + 0.5);
      ctx.lineTo(px(map.widthKm), px(v) + 0.5);
      ctx.stroke();
    }

    // Service zones
    map.hubs.forEach((h, i) => {
      ctx.fillStyle = HUB_COLORS[i % HUB_COLORS.length] + '14';
      ctx.strokeStyle = HUB_COLORS[i % HUB_COLORS.length] + '66';
      ctx.beginPath();
      ctx.arc(px(h.location.x), px(h.location.y), px(h.zoneRadiusKm), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    // Routes
    routes.forEach((r, i) => {
      const hl = highlightRouteId === r.routeId;
      ctx.strokeStyle = ROUTE_PALETTE[i % ROUTE_PALETTE.length] + (highlightRouteId && !hl ? '40' : 'cc');
      ctx.lineWidth = (hl ? 4 : 2) * u;
      if (r.status === 'assigned') {
        ctx.setLineDash([4 * u, 4 * u]);
        ctx.beginPath();
        r.pickupPath.forEach((p, j) => (j === 0 ? ctx.moveTo(px(p.x), px(p.y)) : ctx.lineTo(px(p.x), px(p.y))));
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      r.polyline.forEach((p, j) => (j === 0 ? ctx.moveTo(px(p.x), px(p.y)) : ctx.lineTo(px(p.x), px(p.y))));
      ctx.stroke();
      const last = r.stops.at(-1);
      if (last) ctx.strokeRect(px(last.location.x) - 8 * u, px(last.location.y) - 8 * u, 16 * u, 16 * u);
    });

    // Orders
    for (const o of orders) {
      const color = ORDER_COLORS[o.status] ?? '#000';
      const inTransit = o.status === 'in_transit';
      ctx.beginPath();
      ctx.arc(px(o.location.x), px(o.location.y), (inTransit ? 6.5 : o.stalled ? 5 : 3.5) * u, 0, Math.PI * 2);
      if (inTransit) {
        // Keep the centre visible when another parcel has the same delivery address.
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5 * u;
        ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.fill();
      }
      if (o.stalled) {
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 2 * u;
        ctx.stroke();
      }
    }

    // Sub-hubs
    ctx.font = `bold ${11 * u}px system-ui, sans-serif`;
    map.hubs.forEach((h, i) => {
      ctx.fillStyle = HUB_COLORS[i % HUB_COLORS.length];
      ctx.fillRect(px(h.location.x) - 7 * u, px(h.location.y) - 7 * u, 14 * u, 14 * u);
      ctx.fillStyle = '#111827';
      ctx.fillText(h.hubId, px(h.location.x) + 9 * u, px(h.location.y) - 8 * u);
    });

    // Destination pin (Order status page)
    if (destination) {
      const x = px(destination.x);
      const y = px(destination.y);
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(x, y - 18 * u, 10 * u, Math.PI * 0.85, Math.PI * 2.15);
      ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y - 18 * u, 4 * u, 0, Math.PI * 2);
      ctx.fill();
    }

    if (marker) {
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 2 * u;
      ctx.beginPath();
      ctx.arc(px(marker.x), px(marker.y), 8 * u, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, [map, routes, orders, highlightRouteId, marker, destination, scale, width, height, view]);

  return (
    <div className="map-frame" style={{ width }}>
      <div className="map-surface"
        ref={surface}
        style={{ cursor: onPick ? 'crosshair' : view.zoom > 1 ? 'grab' : 'default' }}
        onPointerDown={ev => {
          if (ev.button !== 0 || drag.current) return;
          ev.currentTarget.setPointerCapture(ev.pointerId);
          drag.current = { id: ev.pointerId, start: localPoint(ev.clientX, ev.clientY), origin: view, moved: false };
        }}
        onPointerMove={ev => {
          const d = drag.current;
          if (!d || d.id !== ev.pointerId) return;
          const p = localPoint(ev.clientX, ev.clientY);
          const dx = p.x - d.start.x;
          const dy = p.y - d.start.y;
          if (!d.moved && Math.hypot(dx, dy) < 4) return;
          d.moved = true;
          setView(v => ({
            zoom: v.zoom,
            x: clamp(d.origin.x - dx / v.zoom, 0, width - width / v.zoom),
            y: clamp(d.origin.y - dy / v.zoom, 0, height - height / v.zoom),
          }));
        }}
        onPointerUp={ev => {
          const d = drag.current;
          if (!d || d.id !== ev.pointerId) return;
          drag.current = null;
          const p = localPoint(ev.clientX, ev.clientY);
          if (!d.moved && Math.hypot(p.x - d.start.x, p.y - d.start.y) < 4) {
            if (onPick) onPick({ x: (view.x + p.x / view.zoom) / scale, y: (view.y + p.y / view.zoom) / scale });
            else if (onSelectDriver) {
              const id = driverAt(p);
              if (id) onSelectDriver(id);
            }
          }
        }}
        onLostPointerCapture={ev => { if (drag.current?.id === ev.pointerId) drag.current = null; }}
      >
        <canvas ref={ref} style={{ aspectRatio: width / height }} />
        <svg aria-hidden="true" viewBox={`${view.x} ${view.y} ${width / view.zoom} ${height / view.zoom}`}>
          {drivers.filter(d => d.status !== 'off_duty').map(d => (
            <DriverMarker key={d.driverId} driver={d} route={routes.find(r => r.driverId === d.driverId)} scale={scale} animate={animateDrivers} zoom={view.zoom} highlight={d.driverId === highlightDriverId} />
          ))}
        </svg>
      </div>
      <div className="map-controls" role="group" aria-label="Map zoom">
        <button type="button" aria-label="Zoom out" disabled={view.zoom <= 1} onClick={() => zoomAt(0.5)}>−</button>
        <button type="button" aria-label="Zoom in" disabled={view.zoom >= 8} onClick={() => zoomAt(2)}>+</button>
        <button type="button" disabled={view.zoom === 1} onClick={() => setView({ x: 0, y: 0, zoom: 1 })}>Fit map</button>
      </div>
    </div>
  );
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

function DriverMarker({ driver, route, scale, animate, zoom, highlight }: {
  driver: NonNullable<Props['drivers']>[number];
  route?: RouteView;
  scale: number;
  animate: boolean;
  zoom: number;
  highlight: boolean;
}) {
  const group = useRef<SVGGElement>(null);
  const position = useRef(driver.location);
  const cursor = useRef<{ route: RouteView; offset: number } | null>(null);
  const { x, y } = driver.location;

  useEffect(() => {
    const previous = cursor.current;
    const lastStop = previous?.route.stops.at(-1)?.location;
    const finished = !route && driver.status === 'idle' && lastStop?.x === x && lastStop.y === y;
    const active = route ?? (finished ? previous?.route : undefined);
    function place(p: Point) {
      position.current = p;
      group.current?.setAttribute('transform', `translate(${p.x * scale} ${p.y * scale})`);
    }
    if (!active) {
      cursor.current = null;
      place({ x, y });
      return;
    }
    const phase = finished ? 'finished' : driver.status === 'delivering' ? 'delivery' : 'pickup';
    const { path, offset: target } = routeMotion(active, { x, y }, phase);
    const from = previous?.route.routeId === active.routeId ? previous.offset : target;
    cursor.current = { route: active, offset: target };
    if (!animate || from === target) {
      place({ x, y });
      return;
    }
    const current = cursor.current;
    current.offset = from;
    const start = performance.now();
    let frame: number;
    function draw(now: number) {
      const progress = Math.min((now - start) / 500, 1);
      current.offset = from + (target - from) * progress;
      place(progress === 1 ? { x, y } : positionOnRoute(path, current.offset));
      if (progress < 1) frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [x, y, scale, animate, route, driver.status]);

  return (
    <g ref={group} transform={`translate(${position.current.x * scale} ${position.current.y * scale})`}>
      <g transform={`scale(${1 / zoom})`}>
        {highlight && <circle r="13" fill="#11182722" stroke="#111827" strokeWidth="2" />}
        <path d="M0 -7 L6 5 H-6 Z" fill={DRIVER_COLORS[driver.status]} />
        <text x={highlight ? 15 : 7} y="4" fontSize={highlight ? 11 : 10} fontWeight={highlight ? 700 : 400} fill="#374151">{driver.driverId}</text>
      </g>
    </g>
  );
}
