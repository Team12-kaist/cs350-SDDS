import { useEffect, useRef } from 'react';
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
}

/**
 * Virtual map: road grid, service zones, sub-hubs, orders, routes and drivers (EIR-01, EIR-15).
 * Coordinates are in km; (0,0) is the top-left corner.
 */
export function MapView({ map, routes = [], orders = [], drivers = [], highlightRouteId, marker, onPick, size = 600 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scale = size / Math.max(map.widthKm, map.heightKm);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = map.widthKm * scale * dpr;
    canvas.height = map.heightKm * scale * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const px = (v: number) => v * scale;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, px(map.widthKm), px(map.heightKm));

    // Road grid
    ctx.strokeStyle = '#eef0f3';
    ctx.lineWidth = 1;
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
      ctx.lineWidth = hl ? 4 : 2;
      ctx.beginPath();
      r.polyline.forEach((p, j) => (j === 0 ? ctx.moveTo(px(p.x), px(p.y)) : ctx.lineTo(px(p.x), px(p.y))));
      ctx.stroke();
    });

    // Orders
    for (const o of orders) {
      ctx.fillStyle = ORDER_COLORS[o.status] ?? '#000';
      ctx.beginPath();
      ctx.arc(px(o.location.x), px(o.location.y), o.stalled ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (o.stalled) {
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    // Sub-hubs
    ctx.font = 'bold 11px system-ui, sans-serif';
    map.hubs.forEach((h, i) => {
      ctx.fillStyle = HUB_COLORS[i % HUB_COLORS.length];
      ctx.fillRect(px(h.location.x) - 7, px(h.location.y) - 7, 14, 14);
      ctx.fillStyle = '#111827';
      ctx.fillText(h.hubId, px(h.location.x) + 9, px(h.location.y) - 8);
    });

    // Drivers
    ctx.font = '10px system-ui, sans-serif';
    for (const d of drivers) {
      if (d.status === 'off_duty') continue;
      const x = px(d.location.x);
      const y = px(d.location.y);
      ctx.fillStyle = DRIVER_COLORS[d.status] ?? '#000';
      ctx.beginPath();
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x + 6, y + 5);
      ctx.lineTo(x - 6, y + 5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#374151';
      ctx.fillText(d.driverId, x + 7, y + 4);
    }

    if (marker) {
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px(marker.x), px(marker.y), 8, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, [map, routes, orders, drivers, highlightRouteId, marker, scale]);

  return (
    <canvas
      ref={ref}
      className="map"
      style={{ width: map.widthKm * scale, height: map.heightKm * scale, cursor: onPick ? 'crosshair' : 'default' }}
      onClick={(ev) => {
        if (!onPick) return;
        const rect = ev.currentTarget.getBoundingClientRect();
        onPick({ x: (ev.clientX - rect.left) / scale, y: (ev.clientY - rect.top) / scale });
      }}
    />
  );
}
