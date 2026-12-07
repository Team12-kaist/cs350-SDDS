import { computeStats, formatSimTime, PARAM_SPECS, type DecisionEngine, type Order, type Route } from '../engine/index.ts';
import type { SimRunner } from './runner.ts';

/**
 * Data sent to each screen. Each role gets only what it needs (SEC-02, EIR-07).
 */

export function mapInfo(e: DecisionEngine) {
  return {
    widthKm: e.map.widthKm,
    heightKm: e.map.heightKm,
    roadSpacingKm: e.map.roadSpacingKm,
    hubs: e.hubs,
  };
}

const routeView = (e: DecisionEngine, r: Route) => ({
  routeId: r.routeId,
  hubId: r.hubId,
  driverId: r.driverId,
  status: r.status,
  waveTime: r.waveTime,
  departureTime: r.departureTime,
  estimatedEndTime: r.estimatedEndTime,
  deadheadKm: r.deadheadKm,
  routeKm: r.routeKm,
  createdByRegrouping: r.createdByRegrouping,
  stops: r.stops.map((s) => ({ ...s, delivered: e.orders.get(s.orderNo)?.status === 'delivered' })),
  polyline: e.routePolyline(r),
  pickupPath: r.pickupOrigin ? e.map.path(r.pickupOrigin, e.hubs.find(h => h.hubId === r.hubId)!.location) : [],
});

const orderView = (o: Order) => ({
  orderNo: o.orderNo,
  location: o.location,
  status: o.status,
  hubId: o.hubId,
  delayed: o.delayed,
  stalled: o.stalled,
  carryOverCount: o.carryOverCount,
  createdAt: o.createdAt,
  source: o.source,
});

/** Admin dashboard (EIR-15 – 19) */
export function adminView(runner: SimRunner) {
  const e = runner.sim.engine;
  return {
    clock: clockView(runner),
    map: mapInfo(e),
    drivers: [...e.drivers.values()].map((d) => ({
      driverId: d.driverId,
      name: d.name,
      status: d.status,
      active: d.active,
      capacity: d.capacity,
      location: d.location,
      currentRouteId: d.currentRouteId ?? null,
    })),
    routes: [...e.routes.values()].filter((r) => r.status === 'assigned' || r.status === 'departed').map((r) => routeView(e, r)),
    orders: [...e.orders.values()].filter((o) => e.isActiveOrder(o)).map(orderView),
    stats: computeStats(e),
    waves: e.waves.slice(-24).reverse(),
    alerts: e.log.filter((l) => ['alert', 'planning_failure', 'invalid_route', 'regroup_failure'].includes(l.type)).slice(-30).reverse(),
    params: e.effectiveParams,
    paramSpecs: PARAM_SPECS,
  };
}

/** Driver console: only the driver's own data (EIR-09 – 13, SEC-02) */
export function driverView(runner: SimRunner, driverId: string) {
  const e = runner.sim.engine;
  const d = e.drivers.get(driverId);
  if (!d) return null;
  const routes = [...e.routes.values()].filter((r) => r.driverId === driverId);
  const current = d.currentRouteId ? e.routes.get(d.currentRouteId) : undefined;
  return {
    clock: clockView(runner),
    map: mapInfo(e),
    driver: { driverId: d.driverId, name: d.name, status: d.status, capacity: d.capacity, active: d.active, location: d.location, shifts: d.shifts },
    currentRoute: current ? routeView(e, current) : null,
    history: routes.filter((r) => r.status === 'completed').slice(-20).reverse().map((r) => routeView(e, r)),
  };
}

/** Order status page (EIR-05, 06, 07): only that order */
export function orderStatusView(e: DecisionEngine, orderNo: string) {
  const o = e.orders.get(orderNo);
  if (!o) return null;
  const route = o.routeId ? e.routes.get(o.routeId) : undefined;
  const stop = route?.stops.find((s) => s.orderNo === orderNo);
  const driver = route ? e.drivers.get(route.driverId) : undefined;
  const showEta = o.status === 'assigned' || o.status === 'out_for_delivery';
  const cancellable =
    ['received', 'in_transit', 'at_subhub'].includes(o.status) ||
    (o.status === 'assigned' && !!route && route.status === 'assigned' && e.now < route.departureTime);
  return {
    orderNo: o.orderNo,
    status: o.status,
    delayed: o.delayed,
    hubId: o.hubId,
    location: o.location,
    estimatedDelivery: showEta && stop ? stop.estimatedArrival : null,
    estimatedDeliveryLabel: showEta && stop ? formatSimTime(stop.estimatedArrival) : null,
    deliveredAt: o.deliveredAt ?? null,
    cancellable,
    now: e.now,
    // Tracking page (EIR-05). Only this order's own progress; no other customers' stops (EIR-07).
    createdAt: o.createdAt,
    hubArrivalAt: o.hubArrivalAt,
    cancelledAt: o.cancelledAt ?? null,
    nextWaveTime: e.nextWaveTime,
    departureTime: route && o.status !== 'cancelled' ? route.departureTime : null,
    stopsBefore: o.status === 'out_for_delivery' && route && stop ? route.stops.filter((s) => s.sequenceNo < stop.sequenceNo && e.orders.get(s.orderNo)?.status !== 'delivered').length : null,
    driver: o.status === 'out_for_delivery' && driver ? { driverId: driver.driverId, status: driver.status, location: driver.location } : null,
  };
}

export function clockView(runner: SimRunner) {
  const e = runner.sim.engine;
  return {
    now: e.now,
    label: formatSimTime(e.now),
    nextWaveTime: e.nextWaveTime,
    minutesToNextWave: e.nextWaveTime - e.now,
    running: runner.running,
    speed: runner.speed,
    mode: runner.mode,
    seed: runner.seed,
  };
}
