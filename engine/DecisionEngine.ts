import { euclidean, GridMap } from './map/GridMap.ts';
import type { MapService } from './map/MapService.ts';
import { DEFAULT_PARAMS, validateParams, type Params } from './params.ts';
import { compareOrderPriority, createFallbackPlanner, planners, validatePlan, type AvailableDriver, type Planner, type PlanningInput } from './planning/index.ts';
import { sequenceStops } from './planning/routeBuilder.ts';
import { Random } from './random.ts';
import type { Scenario } from './scenario.ts';
import { activeShiftWindow, formatSimTime, nextWaveAtOrAfter } from './time.ts';
import type { Driver, EventLogEntry, Order, OrderSource, Point, Route, Shift, SubHub, Wave } from './types.ts';

/** Change events for the outside world (e.g. saving to the database) */
export type EngineEvent =
  | { kind: 'order'; order: Order }
  | { kind: 'route'; route: Route }
  | { kind: 'wave'; wave: Wave }
  | { kind: 'driver'; driver: Driver }
  | { kind: 'log'; entry: EventLogEntry };

export type PreviewResult =
  | { ok: false; reason: string }
  | { ok: true; location: Point; hubId: string; hubArrivalAt: number; targetWave: number; delayed: boolean };

export type CancelResult = { ok: true; message: string } | { ok: false; message: string };

const ACTIVE_ORDER: ReadonlySet<string> = new Set(['received', 'in_transit', 'at_subhub', 'assigned', 'out_for_delivery']);

/**
 * Decision Engine (core component, SRS 1.3).
 * - Allocates each new order to a sub-hub (F1, F2)
 * - At every wave: builds routes, assigns drivers, decides stop sequences (F3)
 * - Handles cancellations, regrouping and carry-over (F4)
 *
 * UIs and simulators talk to the engine only through this class's public methods (MNT-01).
 * All methods are synchronous, so wave planning, regrouping and cancellations can never run concurrently (REL-05).
 */
export class DecisionEngine {
  readonly map: MapService;
  readonly rng: Random;
  readonly hubs: SubHub[];
  readonly orders = new Map<string, Order>();
  readonly drivers = new Map<string, Driver>();
  readonly routes = new Map<string, Route>();
  readonly waves: Wave[] = [];
  readonly log: EventLogEntry[] = [];

  now = 0;
  nextWaveTime = 0;
  params: Params;
  private pendingParams: Params | null = null;
  private planner: Planner;
  private readonly fallback: Planner = createFallbackPlanner();
  private listeners: Array<(e: EngineEvent) => void> = [];
  private regroupSeq = 0;
  private nextArrivalAt = Infinity;

  /** Accumulated values for statistics (FR-ADM-03) */
  readonly acc = { deadheadKm: 0, routeKm: 0, onShiftMin: 0, busyMin: 0, rejectedOrders: 0 };

  constructor(scenario: Scenario, opts: { params?: Partial<Params>; plannerName?: string } = {}) {
    this.params = { ...DEFAULT_PARAMS, ...scenario.params, ...opts.params };
    const errors = validateParams(this.params);
    if (errors.length) throw new Error(`Invalid parameters: ${errors.join(', ')}`);
    this.map = new GridMap(scenario.map.widthKm, scenario.map.heightKm, scenario.map.roadSpacingKm);
    this.rng = new Random(scenario.seed);
    this.planner = (planners[opts.plannerName ?? 'greedy'] ?? planners.greedy)();
    this.hubs = scenario.hubs.map((h) => ({
      hubId: h.hubId,
      name: h.name,
      location: this.map.snap({ x: h.x, y: h.y }),
      zoneRadiusKm: this.params.zoneRadiusKm,
    }));
    for (const d of scenario.drivers) {
      const hub = this.hubs.find((h) => h.hubId === d.startHubId) ?? this.hubs[0];
      this.drivers.set(d.driverId, {
        driverId: d.driverId,
        name: d.name,
        capacity: d.capacity,
        active: true,
        shifts: d.shifts,
        status: 'off_duty',
        location: { ...hub.location },
      });
    }
    this.refreshDuty(0);
    this.nextWaveTime = 0;
  }

  // ───────────────────────── Events ─────────────────────────

  onEvent(fn: (e: EngineEvent) => void): () => void {
    this.listeners.push(fn);
    return () => (this.listeners = this.listeners.filter((l) => l !== fn));
  }

  private emit(e: EngineEvent): void {
    for (const l of this.listeners) l(e);
  }

  addLog(type: string, entity: string, details: string): void {
    const entry = { timestamp: this.now, type, entity, details };
    this.log.push(entry);
    if (this.log.length > 2000) this.log.shift();
    this.emit({ kind: 'log', entry });
  }

  // ───────────────────────── Parameters ─────────────────────────

  /** Changes take effect from the next wave (SRS 2.2.1). Returns a list of error messages (empty = OK). */
  setParams(p: Partial<Params>): string[] {
    const next = { ...(this.pendingParams ?? this.params), ...p };
    const errors = validateParams(next);
    if (errors.length) return errors;
    this.pendingParams = next;
    this.addLog('param_change', 'Parameter', JSON.stringify(p));
    return [];
  }

  get effectiveParams(): Params {
    return this.pendingParams ?? this.params;
  }

  // ───────────────────────── F1, F2: order entry and sub-hub allocation ─────────────────────────

  /** Check before submission: service zone, candidate sub-hubs, expected delay (FR-ORD-02, FR-ORD-04, FR-HUB-01/02/05) */
  previewOrder(raw: Point): PreviewResult {
    if (!this.map.contains(raw)) return { ok: false, reason: 'Delivery is not available at this address' };
    const location = this.map.snap(raw);
    const candidates = this.hubs
      .filter((h) => euclidean(h.location, location) <= this.params.zoneRadiusKm + 1e-9)
      .sort((a, b) => this.map.distanceKm(a.location, location) - this.map.distanceKm(b.location, location));
    if (candidates.length === 0) return { ok: false, reason: 'Delivery is not available at this address' };

    const hubArrivalAt = this.now + this.params.middleMileLeadTimeMin;
    const targetWave = nextWaveAtOrAfter(hubArrivalAt, this.params.waveIntervalMin);
    const choice = candidates.find((h) => !this.isWaveShort(targetWave, h.hubId)) ?? candidates[0];
    return {
      ok: true,
      location,
      hubId: choice.hubId,
      hubArrivalAt,
      targetWave,
      delayed: this.isWaveShort(targetWave, choice.hubId),
    };
  }

  submitOrder(raw: Point, source: OrderSource): { ok: true; order: Order; delayed: boolean; targetWave: number } | { ok: false; reason: string } {
    const pv = this.previewOrder(raw);
    if (!pv.ok) {
      this.acc.rejectedOrders++;
      return pv;
    }
    let orderNo = this.rng.orderNo();
    while (this.orders.has(orderNo)) orderNo = this.rng.orderNo();
    const order: Order = {
      orderNo,
      location: pv.location,
      createdAt: this.now,
      hubId: pv.hubId,
      hubArrivalAt: pv.hubArrivalAt,
      status: 'received',
      delayed: false,
      stalled: false,
      carryOverCount: 0,
      regroupedOnce: false,
      source,
    };
    this.orders.set(orderNo, order);
    this.emit({ kind: 'order', order });
    // FR-HUB-03: right after allocation the order is in middle-mile transit
    order.status = 'in_transit';
    this.nextArrivalAt = Math.min(this.nextArrivalAt, order.hubArrivalAt);
    this.emit({ kind: 'order', order });
    return { ok: true, order, delayed: pv.delayed, targetWave: pv.targetWave };
  }

  /** FR-HUB-05: is wave W short of drivers at system level? (optionally with one extra order at extraHub) */
  isWaveShort(waveTime: number, extraHub?: string): boolean {
    const load = new Map<string, number>();
    for (const o of this.orders.values()) {
      if ((o.status === 'received' || o.status === 'in_transit' || o.status === 'at_subhub') && o.hubArrivalAt <= waveTime) {
        load.set(o.hubId, (load.get(o.hubId) ?? 0) + 1);
      }
    }
    if (extraHub) load.set(extraHub, (load.get(extraHub) ?? 0) + 1);
    const available = this.expectedAvailableDrivers(waveTime);
    const totalLoad = [...load.values()].reduce((a, b) => a + b, 0);
    if (available.length === 0) return totalLoad > 0;
    const avgCap = available.reduce((s, d) => s + d.capacity, 0) / available.length;
    let required = 0;
    for (const l of load.values()) required += Math.ceil(l / avgCap);
    return required > available.length;
  }

  /** Glossary: "Expected available drivers" */
  private expectedAvailableDrivers(waveTime: number): Driver[] {
    return [...this.drivers.values()].filter((d) => {
      if (!d.active) return false;
      const w = activeShiftWindow(d.shifts, waveTime);
      if (!w || w.end < waveTime + this.params.loadingTimeMin) return false;
      const r = d.currentRouteId ? this.routes.get(d.currentRouteId) : undefined;
      return !r || r.estimatedEndTime < waveTime;
    });
  }

  /** FR-HUB-04: middle-mile arrival */
  processArrivals(t: number): void {
    if (t < this.nextArrivalAt) return;
    this.nextArrivalAt = Infinity;
    for (const o of this.orders.values()) {
      if (o.status !== 'in_transit') continue;
      if (o.hubArrivalAt <= t) {
        o.status = 'at_subhub';
        this.emit({ kind: 'order', order: o });
      } else {
        this.nextArrivalAt = Math.min(this.nextArrivalAt, o.hubArrivalAt);
      }
    }
  }

  // ───────────────────────── F3: wave planning ─────────────────────────

  runWave(waveTime: number): Wave {
    if (this.pendingParams) {
      this.params = this.pendingParams;
      this.pendingParams = null;
      for (const h of this.hubs) h.zoneRadiusKm = this.params.zoneRadiusKm;
    }
    const waveId = `W${this.waves.length + 1}`;
    const eligible = [...this.orders.values()]
      .filter((o) => o.status === 'at_subhub')
      .sort((a, b) => compareOrderPriority(a, b) || a.orderNo.localeCompare(b.orderNo));
    const started = Date.now();
    const input: PlanningInput = {
      waveId,
      waveTime,
      orders: eligible,
      drivers: this.availableDrivers(waveTime),
      hubs: this.hubs,
      params: this.params,
      map: this.map,
      deadline: started + this.params.planningTimeLimitSec * 1000, // planning time limit
    };

    let usedFallback = false;
    let output;
    try {
      output = this.planner.plan(input);
      if (Date.now() - started > this.params.planningTimeLimitSec * 1000) {
        throw new Error('planning time limit exceeded');
      }
    } catch (err) {
      // AVL-02: if the main planner fails, use the simple fallback planner
      this.addLog('planning_failure', waveId, `${this.planner.name} failed: ${(err as Error).message}; using fallback`);
      usedFallback = true;
      try {
        output = this.fallback.plan({ ...input, deadline: Infinity }); // the fallback must always complete
      } catch (err2) {
        this.addLog('planning_failure', waveId, `fallback also failed: ${(err2 as Error).message}`);
        output = { routes: [], unassigned: eligible.map((o) => o.orderNo) };
      }
    }

    // REL-01: validate before publishing
    const { valid, invalid } = validatePlan(output.routes, input);
    for (const bad of invalid) {
      this.addLog('invalid_route', bad.route.routeId, bad.reasons.join('; '));
    }
    for (const route of valid) this.publishRoute(route);

    // FR-EXC-01, FR-EXC-09: carry-over
    const assigned = new Set(valid.flatMap((r) => r.stops.map((s) => s.orderNo)));
    let carried = 0;
    for (const o of eligible) {
      if (assigned.has(o.orderNo)) continue;
      carried++;
      this.markCarriedOver(o);
      this.emit({ kind: 'order', order: o });
    }

    const wave: Wave = {
      waveId,
      waveTime,
      eligibleCount: eligible.length,
      assignedCount: assigned.size,
      carriedOverCount: carried,
      planningDurationMs: Date.now() - started,
      usedFallback,
      // EIR-17: per-wave statistics
      availableDrivers: input.drivers.length,
      routesCount: valid.length,
      plannedDeadheadKm: valid.reduce((s, r) => s + r.deadheadKm, 0),
      plannedRouteKm: valid.reduce((s, r) => s + r.routeKm, 0),
    };
    // MNT-04: log the inputs and outputs of every wave so a plan can be analyzed afterwards
    this.addLog(
      'wave_plan',
      waveId,
      JSON.stringify({
        waveTime,
        planner: usedFallback ? this.fallback.name : this.planner.name,
        input: {
          orders: eligible.map((o) => ({ no: o.orderNo, hub: o.hubId, loc: o.location, carry: o.carryOverCount, stalled: o.stalled })),
          drivers: input.drivers.map((d) => ({ id: d.driverId, loc: d.location, cap: d.capacity, shiftEnd: d.shiftEnd })),
        },
        output: {
          routes: valid.map((r) => ({ id: r.routeId, driver: r.driverId, hub: r.hubId, stops: r.stops.map((s) => s.orderNo), departure: r.departureTime, end: r.estimatedEndTime, deadheadKm: r.deadheadKm, routeKm: r.routeKm })),
          rejected: invalid.map((b) => ({ id: b.route.routeId, reasons: b.reasons })),
          carriedOver: eligible.filter((o) => !assigned.has(o.orderNo)).map((o) => o.orderNo),
        },
      }),
    );
    this.waves.push(wave);
    this.emit({ kind: 'wave', wave });
    this.nextWaveTime = nextWaveAtOrAfter(waveTime + 1e-6, this.params.waveIntervalMin);
    return wave;
  }

  /** FR-EXC-01, FR-EXC-09: increase the carry-over count, set the delayed flag, flag Stalled at the threshold */
  private markCarriedOver(o: Order): void {
    o.carryOverCount++;
    o.delayed = true;
    if (!o.stalled && o.carryOverCount >= this.params.starvationThreshold) {
      o.stalled = true;
      this.addLog('alert', o.orderNo, `Stalled after ${o.carryOverCount} carry-overs`);
    }
  }

  /** FR-PLN-03: active, previous route completed, on shift at the wave time */
  private availableDrivers(t: number, onlyIds?: Set<string>): AvailableDriver[] {
    const result: AvailableDriver[] = [];
    for (const d of this.drivers.values()) {
      if (onlyIds ? !onlyIds.has(d.driverId) : !d.active || d.currentRouteId) continue;
      const w = activeShiftWindow(d.shifts, t);
      if (!w) continue;
      result.push({ driverId: d.driverId, location: this.map.snap(d.location), capacity: d.capacity, shiftEnd: w.end });
    }
    return result.sort((a, b) => a.driverId.localeCompare(b.driverId));
  }

  /** FR-PLN-12: publish a route */
  private publishRoute(route: Route): void {
    this.routes.set(route.routeId, route);
    const driver = this.drivers.get(route.driverId)!;
    driver.location = this.map.snap(driver.location);
    route.pickupOrigin = driver.location;
    driver.currentRouteId = route.routeId;
    driver.status = 'heading_to_hub';
    for (const s of route.stops) {
      const o = this.orders.get(s.orderNo)!;
      o.status = 'assigned';
      o.routeId = route.routeId;
      this.emit({ kind: 'order', order: o });
    }
    this.emit({ kind: 'route', route });
    this.emit({ kind: 'driver', driver });
    this.addLog('route_published', route.routeId, `${route.driverId} @ ${route.hubId}, ${route.stops.length} stops, departs ${formatSimTime(route.departureTime)}`);
  }

  // ───────────────────────── F4: cancellation and regrouping ─────────────────────────

  cancelOrder(orderNo: string): CancelResult {
    const o = this.orders.get(orderNo);
    if (!o) return { ok: false, message: 'Order not found' };
    if (o.status === 'cancelled') return { ok: false, message: 'Order is already cancelled' };
    if (o.status === 'delivered' || o.status === 'out_for_delivery') {
      return { ok: false, message: 'The order has already departed and can no longer be cancelled' };
    }
    if (o.status !== 'assigned') {
      // FR-EXC-02: order not assigned yet
      this.markCancelled(o);
      return { ok: true, message: 'Order cancelled' };
    }
    const route = this.routes.get(o.routeId!)!;
    if (route.status !== 'assigned' || this.now >= route.departureTime) {
      return { ok: false, message: 'The order has already departed and can no longer be cancelled' };
    }
    this.markCancelled(o);
    route.stops = route.stops.filter((s) => s.orderNo !== orderNo);
    const lockTime = route.departureTime - this.params.regroupingLockMarginMin;
    const remaining = route.stops.length;

    if (remaining === 0) {
      this.dissolveRoute(route, 'all orders cancelled');
    } else if (
      this.now < lockTime &&
      !route.createdByRegrouping &&
      remaining <= this.params.regroupingThreshold * route.originalSize
    ) {
      this.regroup(route.hubId); // FR-EXC-04
    } else {
      this.resequence(route); // FR-EXC-06, FR-EXC-08
    }
    return { ok: true, message: 'Order cancelled' };
  }

  private markCancelled(o: Order): void {
    o.status = 'cancelled';
    o.cancelledAt = this.now;
    this.emit({ kind: 'order', order: o });
    this.addLog('order_cancelled', o.orderNo, '');
  }

  /** Re-sequence the remaining stops and recompute the ETAs (departure time stays the same) */
  private resequence(route: Route): void {
    const hub = this.hubs.find((h) => h.hubId === route.hubId)!;
    const orders = route.stops.map((s) => this.orders.get(s.orderNo)!);
    const seq = sequenceStops(this.map, hub.location, orders);
    let t = route.departureTime;
    let cur = hub.location;
    let km = 0;
    route.stops = seq.map((o, i) => {
      km += this.map.distanceKm(cur, o.location);
      t += this.map.travelTimeMin(cur, o.location, this.params.speedKmh);
      const stop = { sequenceNo: i + 1, orderNo: o.orderNo, location: o.location, estimatedArrival: t };
      t += this.params.serviceTimeMin;
      cur = o.location;
      return stop;
    });
    route.routeKm = km;
    route.estimatedEndTime = t;
    this.emit({ kind: 'route', route });
  }

  private dissolveRoute(route: Route, reason: string): void {
    route.status = 'dissolved';
    const driver = this.drivers.get(route.driverId)!;
    driver.currentRouteId = undefined;
    driver.location = this.map.snap(driver.location);
    this.refreshDriver(driver, this.now);
    this.emit({ kind: 'route', route });
    this.addLog('route_dissolved', route.routeId, reason);
  }

  /**
   * FR-EXC-04, 05, 07, 08: dissolve the routes of this sub-hub that are not locked yet (before lock time) and regroup them.
   * It is one synchronous call, so it is atomic. If it exceeds the time limit, the result is discarded and the original routes are kept with only the cancelled stops removed.
   */
  private regroup(hubId: string): void {
    const started = Date.now();
    const margin = this.params.regroupingLockMarginMin;
    const targets = [...this.routes.values()].filter(
      (r) =>
        r.hubId === hubId &&
        r.status === 'assigned' &&
        !r.createdByRegrouping && // FR-EXC-08: routes created by regrouping are not dissolved again
        this.now < r.departureTime - margin,
    );
    const orders = targets
      .flatMap((r) => r.stops.map((s) => this.orders.get(s.orderNo)!))
      .sort((a, b) => compareOrderPriority(a, b) || a.orderNo.localeCompare(b.orderNo));
    const driverIds = new Set(targets.map((r) => r.driverId));
    const hub = this.hubs.find((h) => h.hubId === hubId)!;
    const waveId = `RG${++this.regroupSeq}`;
    const input: PlanningInput = {
      waveId,
      waveTime: this.now,
      orders,
      drivers: this.availableDrivers(this.now, driverIds),
      hubs: [hub],
      params: this.params,
      map: this.map,
      deadline: started + this.params.regroupingTimeLimitSec * 1000, // FR-EXC-07 regrouping time limit
    };
    let plan;
    try {
      plan = this.planner.plan(input);
    } catch (err) {
      this.addLog('regroup_failure', waveId, (err as Error).message);
      for (const r of targets) this.resequence(r);
      return;
    }
    if (Date.now() - started > this.params.regroupingTimeLimitSec * 1000) {
      this.addLog('regroup_failure', waveId, 'regrouping time limit exceeded; original routes kept');
      for (const r of targets) this.resequence(r);
      return;
    }
    const { valid } = validatePlan(plan.routes, input);
    const placed = new Set(valid.flatMap((r) => r.stops.map((s) => s.orderNo)));
    const leftOut = orders.filter((o) => !placed.has(o.orderNo));

    // FR-EXC-08: an order may be returned from Assigned to At sub-hub by regrouping at most once.
    // If this regrouping would return such an order a second time, discard it and keep the original routes.
    const twice = leftOut.filter((o) => o.regroupedOnce);
    if (twice.length > 0) {
      this.addLog('regroup_failure', waveId, `would return ${twice.map((o) => o.orderNo).join(', ')} a second time; original routes kept (FR-EXC-08)`);
      for (const r of targets) this.resequence(r);
      return;
    }

    for (const r of targets) this.dissolveRoute(r, `regrouped in ${waveId}`);
    for (const r of valid) {
      r.createdByRegrouping = true;
      r.routeId = r.routeId.replace(/-R(\d+)$/, '-G$1');
      this.publishRoute(r);
    }
    for (const o of leftOut) {
      o.status = 'at_subhub';
      o.routeId = undefined;
      o.regroupedOnce = true;
      this.markCarriedOver(o); // FR-EXC-04: handled as a carried-over order (count + delayed flag)
      this.emit({ kind: 'order', order: o });
    }
    this.addLog('regrouped', waveId, `${targets.length} routes -> ${valid.length}, ${leftOut.length} orders back to sub-hub`);
  }

  // ───────────────────────── Called by the Driver Simulator ─────────────────────────

  driverArrivedAtHub(driverId: string): void {
    const d = this.drivers.get(driverId)!;
    d.status = 'loading';
    this.emit({ kind: 'driver', driver: d });
  }

  routeDeparted(routeId: string): void {
    const r = this.routes.get(routeId)!;
    r.status = 'departed';
    const d = this.drivers.get(r.driverId)!;
    d.status = 'delivering';
    for (const s of r.stops) {
      const o = this.orders.get(s.orderNo)!;
      o.status = 'out_for_delivery';
      this.emit({ kind: 'order', order: o });
    }
    this.emit({ kind: 'route', route: r });
    this.emit({ kind: 'driver', driver: d });
  }

  /** The driver has reached the stop; service (handover) starts now */
  stopArrived(routeId: string, sequenceNo: number, t: number): void {
    const route = this.routes.get(routeId);
    if (!route) return;
    const stop = route.stops.find((s) => s.sequenceNo === sequenceNo);
    if (!stop) return;
    stop.actualArrival = t;
    this.emit({ kind: 'route', route }); // save the actual arrival time right away
  }

  stopDelivered(routeId: string, sequenceNo: number, t: number): void {
    const r = this.routes.get(routeId)!;
    const s = r.stops.find((x) => x.sequenceNo === sequenceNo)!;
    const o = this.orders.get(s.orderNo)!;
    o.status = 'delivered';
    o.deliveredAt = t;
    this.emit({ kind: 'order', order: o });
  }

  routeCompleted(routeId: string, t: number): void {
    const r = this.routes.get(routeId)!;
    r.status = 'completed';
    const d = this.drivers.get(r.driverId)!;
    d.currentRouteId = undefined;
    this.refreshDriver(d, t);
    this.emit({ kind: 'route', route: r });
  }

  updateDriverLocation(driverId: string, p: Point): void {
    this.drivers.get(driverId)!.location = p;
  }

  recordTravel(km: number, kind: 'deadhead' | 'route'): void {
    if (kind === 'deadhead') this.acc.deadheadKm += km;
    else this.acc.routeKm += km;
  }

  // ───────────────────────── Driver status ─────────────────────────

  /** Update Idle / Off duty of drivers without a route according to their shifts, and accumulate utilization */
  refreshDuty(t: number, dtMin = 0): void {
    for (const d of this.drivers.values()) {
      if (dtMin > 0 && d.active && activeShiftWindow(d.shifts, t)) {
        this.acc.onShiftMin += dtMin;
        if (d.currentRouteId) this.acc.busyMin += dtMin;
      }
      if (!d.currentRouteId) this.refreshDriver(d, t);
    }
  }

  private refreshDriver(d: Driver, t: number): void {
    const next = d.active && activeShiftWindow(d.shifts, t) ? 'idle' : 'off_duty';
    if (d.status !== next) {
      d.status = next;
      this.emit({ kind: 'driver', driver: d });
    }
  }

  // ───────────────────────── F5: driver management ─────────────────────────

  addDriver(d: { driverId: string; name: string; capacity: number; shifts?: Shift[]; hubId?: string }): void {
    if (this.drivers.has(d.driverId)) throw new Error('Driver ID already exists');
    const hub = this.hubs.find((h) => h.hubId === d.hubId) ?? this.hubs[0];
    const driver: Driver = {
      driverId: d.driverId,
      name: d.name,
      capacity: d.capacity,
      active: true,
      shifts: d.shifts ?? [],
      status: 'off_duty',
      location: { ...hub.location },
    };
    this.drivers.set(d.driverId, driver);
    this.refreshDriver(driver, this.now);
    this.emit({ kind: 'driver', driver });
  }

  /** Changes take effect from the next wave and never modify an already assigned route (FR-DRV-04) */
  updateDriver(driverId: string, patch: { active?: boolean; capacity?: number; shifts?: Shift[] }): void {
    const d = this.drivers.get(driverId);
    if (!d) throw new Error('Driver not found');
    if (patch.capacity !== undefined) {
      if (!Number.isInteger(patch.capacity) || patch.capacity < 1 || patch.capacity > 30) {
        throw new Error('Capacity must be an integer between 1 and 30');
      }
      d.capacity = patch.capacity;
    }
    if (patch.shifts) d.shifts = patch.shifts;
    if (patch.active !== undefined) d.active = patch.active;
    if (!d.currentRouteId) this.refreshDriver(d, this.now);
    this.emit({ kind: 'driver', driver: d });
  }

  // ───────────────────────── Queries ─────────────────────────

  isActiveOrder(o: Order): boolean {
    return ACTIVE_ORDER.has(o.status);
  }

  /** Line to draw on the map: sub-hub → stops (FR-MAP-03) */
  routePolyline(route: Route): Point[] {
    const hub = this.hubs.find((h) => h.hubId === route.hubId)!;
    const pts: Point[] = [hub.location];
    let cur = hub.location;
    for (const s of route.stops) {
      pts.push(...this.map.path(cur, s.location).slice(1));
      cur = s.location;
    }
    return pts;
  }
}
