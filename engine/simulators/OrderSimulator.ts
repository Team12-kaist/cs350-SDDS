import type { DecisionEngine } from '../DecisionEngine.ts';
import { euclidean } from '../map/GridMap.ts';
import type { Scenario } from '../scenario.ts';
import { timeOfDay } from '../time.ts';
import type { Point } from '../types.ts';

/**
 * Order Simulator (FR-SIM-02, 03).
 * Creates orders at random locations according to the hourly demand profile;
 * some are outside every service zone and some are cancelled later.
 */
export class OrderSimulator {
  private readonly engine: DecisionEngine;
  private readonly scenario: Scenario;
  private pendingCancels: Array<{ at: number; orderNo: string }> = [];
  enabled = true;

  constructor(engine: DecisionEngine, scenario: Scenario) {
    this.engine = engine;
    this.scenario = scenario;
  }

  reset(): void {
    this.pendingCancels = [];
  }

  /** Create the orders of the interval [t0, t1) */
  generate(t0: number, t1: number): void {
    if (!this.enabled) return;
    const e = this.engine;
    const hour = Math.floor(timeOfDay(t0) / 60);
    const perHour = this.scenario.demandPerHour[hour] ?? 0;
    const n = e.rng.poisson((perHour * (t1 - t0)) / 60);
    for (let i = 0; i < n; i++) {
      const outside = e.rng.next() < this.scenario.outOfZoneShare;
      const res = e.submitOrder(outside ? this.pointOutsideZones() : this.pointInsideZone(), 'simulator');
      if (res.ok && e.rng.next() < this.scenario.cancellationShare) {
        // Try to cancel 10 min – 5 h after ordering (rejected if the route has already departed)
        this.pendingCancels.push({ at: t1 + e.rng.range(10, 300), orderNo: res.order.orderNo });
      }
    }
  }

  processCancels(t: number): void {
    const due = this.pendingCancels.filter((c) => c.at <= t);
    if (due.length === 0) return;
    this.pendingCancels = this.pendingCancels.filter((c) => c.at > t);
    for (const c of due) {
      const r = this.engine.cancelOrder(c.orderNo);
      if (!r.ok) this.engine.addLog('cancel_rejected', c.orderNo, r.message);
    }
  }

  private pointInsideZone(): Point {
    const e = this.engine;
    const hub = e.hubs[e.rng.int(e.hubs.length)];
    const r = hub.zoneRadiusKm * Math.sqrt(e.rng.next());
    const a = e.rng.range(0, Math.PI * 2);
    const p = e.map.snap({ x: hub.location.x + r * Math.cos(a), y: hub.location.y + r * Math.sin(a) });
    // If snapping pushed the point outside the zone, use the sub-hub location instead
    return euclidean(p, hub.location) <= hub.zoneRadiusKm ? p : hub.location;
  }

  private pointOutsideZones(): Point {
    const e = this.engine;
    for (let i = 0; i < 100; i++) {
      const p = e.map.snap({ x: e.rng.range(0, e.map.widthKm), y: e.rng.range(0, e.map.heightKm) });
      if (e.hubs.every((h) => euclidean(p, h.location) > h.zoneRadiusKm)) return p;
    }
    return { x: 0, y: 0 };
  }
}
