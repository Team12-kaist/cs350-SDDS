import { euclidean } from '../map/GridMap.ts';
import type { Route } from '../types.ts';
import type { PlanningInput } from './Planner.ts';
import { routeViolations } from './routeBuilder.ts';

/**
 * Plan validation (REL-01). A route that violates any hard constraint is not published; its orders are carried over.
 * Checks: capacity, one sub-hub per route, service zone, shift rules, maximum route duration, one route per driver.
 */
export function validatePlan(routes: Route[], input: PlanningInput): { valid: Route[]; invalid: Array<{ route: Route; reasons: string[] }> } {
  const drivers = new Map(input.drivers.map((d) => [d.driverId, d]));
  const hubs = new Map(input.hubs.map((h) => [h.hubId, h]));
  const orders = new Map(input.orders.map((o) => [o.orderNo, o]));
  const usedDrivers = new Set<string>();
  const usedOrders = new Set<string>();
  const valid: Route[] = [];
  const invalid: Array<{ route: Route; reasons: string[] }> = [];

  for (const route of routes) {
    const reasons: string[] = [];
    const driver = drivers.get(route.driverId);
    const hub = hubs.get(route.hubId);
    if (!driver) reasons.push('driver not available');
    if (!hub) reasons.push('unknown sub-hub');
    if (usedDrivers.has(route.driverId)) reasons.push('driver has more than one route');
    if (driver) reasons.push(...routeViolations(route, driver, input.params));
    for (const s of route.stops) {
      const o = orders.get(s.orderNo);
      if (!o) reasons.push(`order ${s.orderNo} is not eligible`);
      else if (o.hubId !== route.hubId) reasons.push(`order ${s.orderNo} belongs to another sub-hub`);
      else if (hub && euclidean(hub.location, o.location) > input.params.zoneRadiusKm + 1e-9) {
        reasons.push(`order ${s.orderNo} outside service zone`);
      }
      if (usedOrders.has(s.orderNo)) reasons.push(`order ${s.orderNo} assigned twice`);
    }
    if (reasons.length > 0) invalid.push({ route, reasons });
    else {
      valid.push(route);
      usedDrivers.add(route.driverId);
      for (const s of route.stops) usedOrders.add(s.orderNo);
    }
  }
  return { valid, invalid };
}
