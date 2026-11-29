import type { Order, Route } from '../types.ts';
import { compareOrderPriority, PlanningTimeout, type AvailableDriver, type PlanOutput, type Planner, type PlanningInput } from './Planner.ts';
import { buildRoute, routeViolations } from './routeBuilder.ts';

/**
 * Default planning algorithm (greedy). A starting point for the team to improve.
 *
 * 1) Look at orders in global priority order (FR-PLN-10, FR-EXC-09: Stalled first).
 * 2) Send the available driver closest to the sub-hub of the highest-priority unassigned order (the seed).
 *    → Sub-hubs are not planned one after another, so no sub-hub takes all the drivers.
 * 3) Fill remaining slots with feasible orders of the same sub-hub in priority order. Break ties by distance (FR-PLN-09).
 * 4) Dispatch even a single order (FR-PLN-11). Orders no driver can serve under the constraints are carried over.
 *
 * The fallback keeps input order for equal-priority orders (AVL-02).
 */
export class GreedyPlanner implements Planner {
  readonly name: string;
  private readonly optimizeDistance: boolean;

  constructor(optimizeDistance = true) {
    this.optimizeDistance = optimizeDistance;
    this.name = optimizeDistance ? 'greedy' : 'fallback';
  }

  plan(input: PlanningInput): PlanOutput {
    const { map, params } = input;
    const hubs = new Map(input.hubs.map((h) => [h.hubId, h]));
    const done = new Set<string>(); // assigned, or given up for this wave
    const assigned = new Set<string>();
    let drivers: AvailableDriver[] = [...input.drivers];
    const routes: Route[] = [];

    for (const seed of input.orders) {
      if (Date.now() > input.deadline) throw new PlanningTimeout();
      if (drivers.length === 0) break;
      if (done.has(seed.orderNo)) continue;
      const hub = hubs.get(seed.hubId)!;
      const byDeadhead = [...drivers].sort(
        (a, b) =>
          map.distanceKm(a.location, hub.location) - map.distanceKm(b.location, hub.location) ||
          a.driverId.localeCompare(b.driverId),
      );

      let placed = false;
      for (const driver of byDeadhead) {
        const make = (orders: Order[]) =>
          buildRoute({
            routeId: `${input.waveId}-R${routes.length + 1}`,
            waveId: input.waveId,
            waveTime: input.waveTime,
            hub,
            driver,
            orders,
            params,
            map,
          });
        let current = [seed];
        let route = make(current);
        if (routeViolations(route, driver, params).length > 0) continue;

        const pool = input.orders.filter(
          (o) => o.hubId === seed.hubId && !done.has(o.orderNo) && o.orderNo !== seed.orderNo,
        );
        while (current.length < driver.capacity && pool.length > 0) {
          const last = route.stops[route.stops.length - 1].location;
          if (this.optimizeDistance) {
            pool.sort((a, b) =>
              compareOrderPriority(a, b) || map.distanceKm(last, a.location) - map.distanceKm(last, b.location),
            );
          }
          let added = false;
          for (let i = 0; i < pool.length; i++) {
            const cand = make([...current, pool[i]]);
            if (routeViolations(cand, driver, params).length === 0) {
              current = [...current, pool[i]];
              route = cand;
              pool.splice(i, 1);
              added = true;
              break;
            }
          }
          if (!added) break;
        }

        routes.push(route);
        for (const o of current) {
          done.add(o.orderNo);
          assigned.add(o.orderNo);
        }
        drivers = drivers.filter((d) => d.driverId !== driver.driverId);
        placed = true;
        break;
      }
      if (!placed) done.add(seed.orderNo); // no driver can serve this order within the constraints
    }

    return {
      routes,
      unassigned: input.orders.filter((o) => !assigned.has(o.orderNo)).map((o) => o.orderNo),
    };
  }
}
