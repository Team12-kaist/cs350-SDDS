import type { DecisionEngine } from '../DecisionEngine.ts';
import type { Point } from '../types.ts';

type Phase = 'heading' | 'loading' | 'to_stop' | 'service';

interface Progress {
  routeId: string;
  phase: Phase;
  path: Point[]; // remaining corner points to pass (current location excluded)
  stopIdx: number;
  serviceUntil: number;
}

/**
 * Driver Simulator (FR-SIM-04, 05).
 * Moves drivers along their assigned routes: current location → sub-hub (deadhead) → loading → stops.
 * It never changes engine state directly; it calls DecisionEngine methods (MNT-01).
 */
export class DriverSimulator {
  private readonly engine: DecisionEngine;
  private readonly progress = new Map<string, Progress>();

  constructor(engine: DecisionEngine) {
    this.engine = engine;
  }

  reset(): void {
    this.progress.clear();
  }

  /** Move all drivers from simulation time t0 to t1 */
  advance(t0: number, t1: number): void {
    const e = this.engine;
    for (const d of e.drivers.values()) {
      const route = d.currentRouteId ? e.routes.get(d.currentRouteId) : undefined;
      if (!route) {
        this.progress.delete(d.driverId);
        continue;
      }
      let p = this.progress.get(d.driverId);
      if (!p || p.routeId !== route.routeId) {
        const hub = e.hubs.find((h) => h.hubId === route.hubId)!;
        p = { routeId: route.routeId, phase: 'heading', path: e.map.path(d.location, hub.location).slice(1), stopIdx: 0, serviceUntil: 0 };
        this.progress.set(d.driverId, p);
      }

      let t = t0;
      while (t < t1 - 1e-9) {
        if (p.phase === 'heading' || p.phase === 'to_stop') {
          const moved = this.move(d.driverId, d.location, p.path, t1 - t, p.phase === 'heading' ? 'deadhead' : 'route');
          t += moved.usedMin;
          if (p.path.length > 0) break; // did not arrive within this step
          if (p.phase === 'heading') {
            e.driverArrivedAtHub(d.driverId);
            p.phase = 'loading';
          } else {
            e.stopArrived(route.routeId, route.stops[p.stopIdx].sequenceNo, t);
            p.phase = 'service';
            p.serviceUntil = t + e.params.serviceTimeMin;
          }
        } else if (p.phase === 'loading') {
          if (t < route.departureTime) {
            t = Math.min(t1, route.departureTime);
            continue;
          }
          e.routeDeparted(route.routeId);
          p.phase = 'to_stop';
          p.stopIdx = 0;
          p.path = e.map.path(d.location, route.stops[0].location).slice(1);
        } else {
          // service: the stop is delivered once the service time has passed (FR-SIM-05)
          if (t < p.serviceUntil) {
            t = Math.min(t1, p.serviceUntil);
            continue;
          }
          e.stopDelivered(route.routeId, route.stops[p.stopIdx].sequenceNo, t);
          p.stopIdx++;
          if (p.stopIdx >= route.stops.length) {
            e.routeCompleted(route.routeId, t);
            this.progress.delete(d.driverId);
            break;
          }
          p.phase = 'to_stop';
          p.path = e.map.path(d.location, route.stops[p.stopIdx].location).slice(1);
        }
      }
    }
  }

  /** Move along the path for at most budgetMin minutes. Passed corner points are removed from path. */
  private move(driverId: string, from: Point, path: Point[], budgetMin: number, kind: 'deadhead' | 'route'): { usedMin: number } {
    const kmPerMin = this.engine.params.speedKmh / 60;
    let loc = from;
    let budget = budgetMin;
    let used = 0;
    while (budget > 1e-12 && path.length > 0) {
      const next = path[0];
      const d = Math.hypot(next.x - loc.x, next.y - loc.y); // straight road between corner points
      const need = d / kmPerMin;
      if (need <= budget) {
        loc = next;
        path.shift();
        budget -= need;
        used += need;
        this.engine.recordTravel(d, kind);
      } else {
        const f = budget / need;
        loc = { x: loc.x + (next.x - loc.x) * f, y: loc.y + (next.y - loc.y) * f };
        this.engine.recordTravel(d * f, kind);
        used += budget;
        budget = 0;
      }
    }
    this.engine.updateDriverLocation(driverId, loc);
    return { usedMin: used };
  }
}
