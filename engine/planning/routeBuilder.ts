import type { MapService } from '../map/MapService.ts';
import type { Params } from '../params.ts';
import type { Order, Point, Route, SubHub } from '../types.ts';
import type { AvailableDriver } from './Planner.ts';

/**
 * Shared route helpers: stop sequence (FR-PLN-07), departure time (FR-PLN-08), estimated arrival times,
 * constraint checks (FR-PLN-04 – 06). Used by all planners.
 */

/** Stop sequence starting at the sub-hub: nearest neighbor + 2-opt improvement */
export function sequenceStops(map: MapService, start: Point, orders: Order[]): Order[] {
  const rest = [...orders];
  const seq: Order[] = [];
  let cur = start;
  while (rest.length > 0) {
    let bi = 0;
    for (let i = 1; i < rest.length; i++) {
      if (map.distanceKm(cur, rest[i].location) < map.distanceKm(cur, rest[bi].location)) bi = i;
    }
    const [o] = rest.splice(bi, 1);
    seq.push(o);
    cur = o.location;
  }
  // 2-opt: reverse a segment if that makes the route shorter (the route ends at the last stop; no return to the sub-hub)
  const len = (s: Order[]) => pathLength(map, start, s.map((o) => o.location));
  let improved = true;
  while (improved && seq.length > 3) {
    improved = false;
    for (let i = 0; i < seq.length - 1; i++) {
      for (let j = i + 1; j < seq.length; j++) {
        const cand = [...seq.slice(0, i), ...seq.slice(i, j + 1).reverse(), ...seq.slice(j + 1)];
        if (len(cand) + 1e-9 < len(seq)) {
          seq.splice(0, seq.length, ...cand);
          improved = true;
        }
      }
    }
  }
  return seq;
}

export function pathLength(map: MapService, start: Point, points: Point[]): number {
  let total = 0;
  let cur = start;
  for (const p of points) {
    total += map.distanceKm(cur, p);
    cur = p;
  }
  return total;
}

/** Build a route for the given driver, sub-hub and orders, and compute times and distances. Does not check constraints. */
export function buildRoute(args: {
  routeId: string;
  waveId: string;
  waveTime: number;
  hub: SubHub;
  driver: AvailableDriver;
  orders: Order[];
  params: Params;
  map: MapService;
  resequence?: boolean;
  createdByRegrouping?: boolean;
}): Route {
  const { hub, driver, params, map } = args;
  const seq = args.resequence === false ? args.orders : sequenceStops(map, hub.location, args.orders);
  const deadheadKm = map.distanceKm(driver.location, hub.location);
  const hubArrivalTime = args.waveTime + map.travelTimeMin(driver.location, hub.location, params.speedKmh);
  const departureTime = Math.max(args.waveTime, hubArrivalTime) + params.loadingTimeMin;
  let t = departureTime;
  let cur = hub.location;
  let routeKm = 0;
  const stops = seq.map((o, i) => {
    routeKm += map.distanceKm(cur, o.location);
    t += map.travelTimeMin(cur, o.location, params.speedKmh);
    const stop = { sequenceNo: i + 1, orderNo: o.orderNo, location: o.location, estimatedArrival: t };
    t += params.serviceTimeMin;
    cur = o.location;
    return stop;
  });
  return {
    routeId: args.routeId,
    waveId: args.waveId,
    hubId: hub.hubId,
    driverId: driver.driverId,
    originalSize: stops.length,
    createdByRegrouping: args.createdByRegrouping ?? false,
    waveTime: args.waveTime,
    hubArrivalTime,
    departureTime,
    estimatedEndTime: t,
    deadheadKm,
    routeKm,
    stops,
    status: 'assigned',
  };
}

/** List of violated constraints (FR-PLN-04 – 06). Empty = feasible route. */
export function routeViolations(route: Route, driver: AvailableDriver, params: Params): string[] {
  const v: string[] = [];
  if (route.stops.length === 0) v.push('empty route');
  if (route.stops.length > driver.capacity) v.push('capacity exceeded (FR-PLN-04)');
  if (route.departureTime > driver.shiftEnd + 1e-9) v.push('departs after shift end (FR-PLN-05a)');
  if (route.estimatedEndTime > driver.shiftEnd + params.shiftOverrunMin + 1e-9) v.push('ends after shift overrun allowance (FR-PLN-05b)');
  if (route.estimatedEndTime - route.departureTime > params.maxRouteDurationMin + 1e-9) v.push('exceeds maximum route duration (FR-PLN-06)');
  return v;
}
