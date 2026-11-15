import type { DecisionEngine } from './DecisionEngine.ts';

/** FR-ADM-03 statistics */
export interface Stats {
  totalKm: number;
  deadheadKm: number;
  routeKm: number;
  baselineKm: number;
  savedPercent: number | null;
  avgOrdersPerRoute: number | null;
  ordersAccepted: number;
  ordersRejected: number;
  ordersDelivered: number;
  ordersCancelled: number;
  avgOrderToDeliveryMin: number | null;
  carriedOverOrders: number;
  carriedOverShare: number | null;
  wavesTotal: number;
  wavesWithCarryOver: number;
  wavesWithCarryOverShare: number | null;
  driverUtilization: number | null;
  stalledOrders: number;
}

export function computeStats(e: DecisionEngine): Stats {
  let delivered = 0, cancelled = 0, carried = 0, stalled = 0, sumDelivery = 0, baseline = 0;
  const hubLoc = new Map(e.hubs.map((h) => [h.hubId, h.location]));
  for (const o of e.orders.values()) {
    if (o.carryOverCount > 0) carried++;
    if (o.stalled && e.isActiveOrder(o)) stalled++;
    if (o.status === 'cancelled') cancelled++;
    if (o.status === 'delivered') {
      delivered++;
      sumDelivery += (o.deliveredAt ?? o.createdAt) - o.createdAt;
      // Baseline: distance if every order were delivered on its own round trip from its sub-hub (SRS 1.1)
      baseline += 2 * e.map.distanceKm(hubLoc.get(o.hubId)!, o.location);
    }
  }
  const completed = [...e.routes.values()].filter((r) => r.status === 'completed');
  const total = e.acc.deadheadKm + e.acc.routeKm;
  const wavesWithCarry = e.waves.filter((w) => w.carriedOverCount > 0).length;
  const accepted = e.orders.size;
  const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
  const saved = ratio(baseline - total, baseline);
  return {
    totalKm: total,
    deadheadKm: e.acc.deadheadKm,
    routeKm: e.acc.routeKm,
    baselineKm: baseline,
    savedPercent: saved === null ? null : saved * 100,
    avgOrdersPerRoute: ratio(completed.reduce((s, r) => s + r.stops.length, 0), completed.length),
    ordersAccepted: accepted,
    ordersRejected: e.acc.rejectedOrders,
    ordersDelivered: delivered,
    ordersCancelled: cancelled,
    avgOrderToDeliveryMin: ratio(sumDelivery, delivered),
    carriedOverOrders: carried,
    carriedOverShare: ratio(carried, accepted),
    wavesTotal: e.waves.length,
    wavesWithCarryOver: wavesWithCarry,
    wavesWithCarryOverShare: ratio(wavesWithCarry, e.waves.length),
    driverUtilization: ratio(e.acc.busyMin, e.acc.onShiftMin),
    stalledOrders: stalled,
  };
}

/** FR-ADM-04: CSV export */
export function statsToCsv(e: DecisionEngine): string {
  const s = computeStats(e);
  const rows: string[] = ['section,key,value'];
  for (const [k, v] of Object.entries(s)) rows.push(`summary,${k},${v ?? ''}`);
  rows.push('');
  rows.push('wave_id,wave_time_min,eligible,assigned,carried_over,available_drivers,routes,deadhead_km,route_km,avg_orders_per_route,driver_use,planning_ms,fallback');
  for (const w of e.waves) {
    rows.push(
      [
        w.waveId, w.waveTime, w.eligibleCount, w.assignedCount, w.carriedOverCount, w.availableDrivers, w.routesCount,
        w.plannedDeadheadKm.toFixed(2), w.plannedRouteKm.toFixed(2),
        w.routesCount ? (w.assignedCount / w.routesCount).toFixed(2) : '',
        w.availableDrivers ? (w.routesCount / w.availableDrivers).toFixed(3) : '',
        w.planningDurationMs, w.usedFallback,
      ].join(','),
    );
  }
  return rows.join('\n');
}
