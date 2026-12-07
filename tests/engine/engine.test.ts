import { describe, expect, it } from 'vitest';
import { computeStats, Simulation } from '../../engine/index.ts';
import { everyDay } from '../../engine/scenario.ts';
import { loadDefaultScenario, quietScenario } from '../helpers.ts';

describe('order entry and sub-hub allocation (F1, F2)', () => {
  it('rejects a location outside every service zone (FR-ORD-02)', () => {
    const sim = new Simulation(quietScenario());
    const r = sim.engine.submitOrder({ x: 12, y: 12 }, 'customer');
    expect(r.ok).toBe(false);
  });

  it('allocates to the nearest covering sub-hub and sets the arrival time (FR-HUB-01, 03)', () => {
    const sim = new Simulation(quietScenario());
    const r = sim.engine.submitOrder({ x: 3.5, y: 3.5 }, 'customer');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.order.hubId).toBe('H1');
    expect(r.order.status).toBe('in_transit');
    expect(r.order.hubArrivalAt).toBe(180);
  });

  it('issues unique, non-sequential order numbers (FR-ORD-03)', () => {
    const sim = new Simulation(quietScenario());
    const nos = Array.from({ length: 50 }, () => {
      const r = sim.engine.submitOrder({ x: 3, y: 4 }, 'customer');
      return r.ok ? r.order.orderNo : '';
    });
    expect(new Set(nos).size).toBe(50);
  });
});

describe('wave planning (F3) and delivery (F6)', () => {
  it('assigns an order at the first wave after it arrives and delivers it', () => {
    const sim = new Simulation(quietScenario());
    sim.advance(7 * 60); // 07:00, day-shift drivers start
    const r = sim.engine.submitOrder({ x: 4, y: 4 }, 'customer');
    if (!r.ok) throw new Error(r.reason);
    sim.advance(180); // arrives at the sub-hub at 10:00 → wave at 10:00
    expect(r.order.status === 'assigned' || r.order.status === 'out_for_delivery').toBe(true);
    sim.advance(120);
    expect(r.order.status).toBe('delivered');
  });

  it('dispatches a single eligible order as a one-stop route (FR-PLN-11)', () => {
    const sim = new Simulation(quietScenario());
    sim.advance(7 * 60);
    sim.engine.submitOrder({ x: 9, y: 4 }, 'customer');
    sim.advance(181);
    const routes = [...sim.engine.routes.values()];
    expect(routes).toHaveLength(1);
    expect(routes[0].stops).toHaveLength(1);
  });

  it('never exceeds driver capacity and never gives a driver two routes (REL-01, REL-05)', () => {
    const sim = new Simulation(loadDefaultScenario());
    sim.advance(2 * 1440);
    const byDriver = new Map<string, number>();
    for (const r of sim.engine.routes.values()) {
      const cap = sim.engine.drivers.get(r.driverId)!.capacity;
      expect(r.originalSize).toBeLessThanOrEqual(cap);
      if (r.status === 'assigned' || r.status === 'departed') byDriver.set(r.driverId, (byDriver.get(r.driverId) ?? 0) + 1);
    }
    for (const n of byDriver.values()) expect(n).toBeLessThanOrEqual(1);
  });

  it('replays the same orders, deliveries and statistics across different tick intervals (REL-03)', () => {
    const a = new Simulation(loadDefaultScenario());
    const b = new Simulation(loadDefaultScenario());
    a.advance(1440);
    const intervals = [0.003, 0.12, 2.127, 0.5, 3.25]; // six simulation minutes per cycle
    for (let cycle = 0; cycle < 240; cycle++) {
      for (const interval of intervals) b.advance(interval);
    }
    expect(b.now).toBe(1440);
    expect(b.engine.orders).toEqual(a.engine.orders);
    expect(b.engine.routes).toEqual(a.engine.routes);
    expect(b.engine.drivers).toEqual(a.engine.drivers);
    expect(computeStats(a.engine)).toEqual(computeStats(b.engine));
  });

  it('retains partial seconds and runs a fractional-minute wave at its scheduled time', () => {
    const sim = new Simulation(quietScenario(), { params: { waveIntervalMin: 30.125 } });
    sim.advance(30.12);
    expect(sim.engine.waves).toHaveLength(1);
    sim.advance(0.005);
    expect(sim.now).toBe(30.125);
    expect(sim.engine.waves.at(-1)?.waveTime).toBe(30.125);
    sim.advance(0.01);
    expect(sim.now).toBe(1808 / 60);
  });

  it('saves at least 30% distance vs. the baseline in the default scenario (PR-08)', () => {
    const sim = new Simulation(loadDefaultScenario());
    sim.advance(1440);
    expect(computeStats(sim.engine).savedPercent!).toBeGreaterThanOrEqual(30);
  });

  it('keeps the default 16-driver roster on the three daily shifts (SRS 3.6.3)', () => {
    const drivers = loadDefaultScenario().drivers;
    expect(drivers).toHaveLength(16);
    for (let n = 1; n <= 16; n++) {
      const id = 'D' + String(n).padStart(2, '0');
      const shifts = n <= 6 ? everyDay('07:00', '16:00') : n <= 12 ? everyDay('13:00', '22:00') : everyDay('22:00', '07:00');
      expect(drivers.find((driver) => driver.driverId === id)?.shifts).toEqual(shifts);
    }
  });

  it('shares a long route with a spare driver so both can take orders at the next wave', () => {
    const scenario = quietScenario();
    scenario.drivers = scenario.drivers.slice(0, 2).map((d) => ({ ...d, startHubId: 'H1' }));
    const sim = new Simulation(scenario, { params: { middleMileLeadTimeMin: 0, serviceTimeMin: 8 } });
    sim.advance(7 * 60 + 1);
    for (let i = 0; i < 8; i++) sim.engine.submitOrder({ x: 3, y: 3 }, 'customer');
    sim.advance(59);
    expect(sim.engine.waves.at(-1)?.assignedCount).toBe(8);
    sim.engine.submitOrder({ x: 3, y: 3 }, 'customer');
    sim.engine.submitOrder({ x: 9, y: 3 }, 'customer');
    sim.advance(60);
    expect(sim.engine.waves.at(-1)?.assignedCount).toBe(2);
  });
});

describe('exceptions (F4)', () => {
  it('cancels an unassigned order (FR-EXC-02)', () => {
    const sim = new Simulation(quietScenario());
    const r = sim.engine.submitOrder({ x: 4, y: 4 }, 'customer');
    if (!r.ok) throw new Error();
    expect(sim.engine.cancelOrder(r.order.orderNo).ok).toBe(true);
    expect(r.order.status).toBe('cancelled');
  });

  it('rejects cancellation after departure (FR-EXC-03)', () => {
    const sim = new Simulation(quietScenario());
    sim.advance(7 * 60);
    const r = sim.engine.submitOrder({ x: 3, y: 6 }, 'customer');
    if (!r.ok) throw new Error();
    sim.advance(180 + 30);
    expect(r.order.status === 'out_for_delivery' || r.order.status === 'delivered').toBe(true);
    expect(sim.engine.cancelOrder(r.order.orderNo).ok).toBe(false);
  });

  it('carries over orders when no driver is available (FR-EXC-01)', () => {
    const sc = quietScenario();
    sc.drivers = sc.drivers.map((d) => ({ ...d, shifts: [] }));
    const sim = new Simulation(sc);
    const r = sim.engine.submitOrder({ x: 4, y: 4 }, 'customer');
    if (!r.ok) throw new Error();
    expect(r.delayed).toBe(true); // FR-ORD-04: delay notice
    sim.advance(180 + 61);
    expect(r.order.carryOverCount).toBe(2);
    expect(r.order.delayed).toBe(true);
  });
});
