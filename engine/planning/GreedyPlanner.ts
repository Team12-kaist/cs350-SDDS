import type { Order, Route } from '../types.ts';
import { nextWaveAtOrAfter } from '../time.ts';
import { compareOrderPriority, PlanningTimeout, type AvailableDriver, type PlanOutput, type Planner, type PlanningInput } from './Planner.ts';
import { buildRoute, routeViolations } from './routeBuilder.ts';

/**
 * Default planning algorithm (greedy).
 *
 * 1) Look at orders in global priority order (FR-PLN-10, FR-EXC-09: Stalled first).
 * 2) Send the available driver closest to the sub-hub of the highest-priority unassigned order (the seed).
 *    → Sub-hubs are not planned one after another, so no sub-hub takes all the drivers.
 * 3) Fill remaining slots with feasible orders of the same sub-hub in priority order. Break ties by distance (FR-PLN-09).
 * 4) Dispatch even a single order (FR-PLN-11). Orders no driver can serve under the constraints are carried over.
 * 5) Try clustering the selected orders to free more drivers for the next wave.
 * The fallback uses only the priority pass and keeps input order for ties (AVL-02).
 */
export class GreedyPlanner implements Planner {
  readonly name: string;
  private readonly optimizeDistance: boolean;

  constructor(optimizeDistance = true) {
    this.optimizeDistance = optimizeDistance;
    this.name = optimizeDistance ? 'greedy' : 'fallback';
  }

  plan(input: PlanningInput): PlanOutput {
    const priorityPlan = this.groupOrders(input, false);
    if (!this.optimizeDistance || priorityPlan.routes.length === 0 || input.drivers.length < 2) return priorityPlan;

    // FR-PLN-10: fix admission before grouping geographically. A nearby order
    // must never displace a higher-priority order selected for this wave.
    const carried = new Set(priorityPlan.unassigned);
    const selected = input.orders.filter((order) => !carried.has(order.orderNo));
    const nextWave = nextWaveAtOrAfter(input.waveTime + 1e-6, input.params.waveIntervalMin);
    const onShiftNextWave = new Set(input.drivers.filter((d) => d.shiftEnd > nextWave).map((d) => d.driverId));
    const busyNextWave = (routes: Route[]) =>
      routes.filter((r) => onShiftNextWave.has(r.driverId) && r.estimatedEndTime >= nextWave).length;
    const totalDistance = (routes: Route[]) => routes.reduce((km, r) => km + r.deadheadKm + r.routeKm, 0);
    let best = priorityPlan;
    // First try shorter routes. If some drivers still miss the next wave,
    // try sharing stops with spare drivers to finish before that wave.
    for (const finishBefore of [Infinity, nextWave]) {
      let clustered: PlanOutput;
      try {
        clustered = this.groupOrders({ ...input, orders: selected }, true, finishBefore);
      } catch (error) {
        if (error instanceof PlanningTimeout) break;
        throw error;
      }
      if (clustered.unassigned.length > 0) continue;
      const busyDifference = busyNextWave(clustered.routes) - busyNextWave(best.routes);
      if (busyDifference < 0 || (busyDifference === 0 && totalDistance(clustered.routes) < totalDistance(best.routes))) {
        best = { routes: clustered.routes, unassigned: priorityPlan.unassigned };
      }
      if (busyNextWave(best.routes) === 0) break;
    }
    if (busyNextWave(best.routes) > 0) {
      this.rebalance(input, best.routes, nextWave, onShiftNextWave);
    }
    return best;
  }

  /** Move stops off routes that occupy a driver at the next wave. A move can
   * help even when the other hubs cannot finish all of their routes in time. */
  private rebalance(input: PlanningInput, routes: Route[], nextWave: number, onShift: Set<string>): void {
    const orders = new Map(input.orders.map((o) => [o.orderNo, o]));
    const hubs = new Map(input.hubs.map((h) => [h.hubId, h]));
    const drivers = new Map(input.drivers.map((d) => [d.driverId, d]));
    const overtime = (r: Route) => onShift.has(r.driverId) && r.estimatedEndTime >= nextWave
      ? r.estimatedEndTime - nextWave + 1e-6 : 0;
    const rebuild = (driver: AvailableDriver, hubId: string, routeId: string, members: Order[]) =>
      buildRoute({ ...input, hub: hubs.get(hubId)!, driver, routeId, orders: members });

    for (let i = 0; i < routes.length; i++) {
      const source = routes[i];
      if (!overtime(source) || source.stops.length < 2) continue;
      const members = source.stops.map((s) => orders.get(s.orderNo)!);
      const sourceDriver = drivers.get(source.driverId)!;
      const removals = members.map((order) => ({
        order,
        shorter: rebuild(sourceDriver, source.hubId, source.routeId, members.filter((o) => o !== order)),
      })).filter(({ shorter }) => routeViolations(shorter, sourceDriver, input.params).length === 0);
      let bestMove: { source: Route; target: Route; targetIndex: number } | undefined;
      let bestFreed = 0;
      let bestMinutes = 0;
      for (const driver of input.drivers) {
        if (Date.now() >= input.deadline) return;
        const targetIndex = routes.findIndex((r) => r.driverId === driver.driverId);
        const target = routes[targetIndex];
        if (target && (target === source || target.hubId !== source.hubId || target.stops.length >= driver.capacity)) continue;
        const targetOrders = target?.stops.map((s) => orders.get(s.orderNo)!) ?? [];
        for (const { order, shorter } of removals) {
          if (Date.now() >= input.deadline) return;
          const longer = rebuild(driver, source.hubId, target?.routeId ?? `${input.waveId}-R${routes.length + 1}`, [...targetOrders, order]);
          if (routeViolations(longer, driver, input.params).length) continue;
          const oldTarget = target ? overtime(target) : 0;
          const freed = 1 + Number(oldTarget > 0) - Number(overtime(shorter) > 0) - Number(overtime(longer) > 0);
          const minutes = overtime(source) + oldTarget - overtime(shorter) - overtime(longer);
          if (freed > bestFreed || (freed === bestFreed && minutes > bestMinutes + 1e-8)) {
            bestFreed = freed;
            bestMinutes = minutes;
            bestMove = { source: shorter, target: longer, targetIndex };
          }
        }
      }
      if (!bestMove) continue;
      routes[i] = bestMove.source;
      if (bestMove.targetIndex < 0) routes.push(bestMove.target);
      else routes[bestMove.targetIndex] = bestMove.target;
      i--; // More than one stop may need to move before the driver is free.
    }
  }

  private groupOrders(input: PlanningInput, cluster: boolean, finishBefore = Infinity): PlanOutput {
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
              (cluster ? 0 : compareOrderPriority(a, b)) || map.distanceKm(last, a.location) - map.distanceKm(last, b.location),
            );
          }
          let added = false;
          for (let i = 0; i < pool.length; i++) {
            const cand = make([...current, pool[i]]);
            if (cand.estimatedEndTime < finishBefore && routeViolations(cand, driver, params).length === 0) {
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
