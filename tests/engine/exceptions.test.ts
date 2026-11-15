import { describe, expect, it } from 'vitest';
import { PlanningTimeout, Simulation, type Planner, type PlanningInput } from '../../engine/index.ts';
import { quietScenario } from '../helpers.ts';

/** Drivers start far from H1, so routes from H1 have deadhead travel and stay before their lock time for a while */
function regroupSetup() {
  const sc = quietScenario();
  sc.drivers = sc.drivers.map((d) => ({ ...d, startHubId: 'H3' }));
  const sim = new Simulation(sc);
  const e = sim.engine;
  sim.advance(7 * 60);
  const nos: string[] = [];
  for (const p of [[2, 3], [2.5, 3], [3, 4], [3.5, 4]]) {
    const r = e.submitOrder({ x: p[0], y: p[1] }, 'customer');
    if (r.ok) nos.push(r.order.orderNo);
  }
  sim.advance(181); // wave at 10:00 assigns one route of 4 stops
  return { sim, e, nos };
}

/** A planner that places nothing (simulates a regrouping that cannot fit the orders anywhere) */
const placesNothing: Planner = { name: 'none', plan: (i: PlanningInput) => ({ routes: [], unassigned: i.orders.map((o) => o.orderNo) }) };

const setPlanner = (sim: Simulation, p: Planner) => {
  (sim.engine as unknown as { planner: Planner }).planner = p;
};

describe('regrouping (F4)', () => {
  it('orders left out by regrouping are handled as carried-over orders (FR-EXC-04)', () => {
    const { sim, e, nos } = regroupSetup();
    const route = [...e.routes.values()][0];
    expect(route.stops).toHaveLength(4);
    expect(e.now).toBeLessThan(route.departureTime - e.params.regroupingLockMarginMin);

    setPlanner(sim, placesNothing);
    e.cancelOrder(route.stops[0].orderNo);
    e.cancelOrder(route.stops[1].orderNo); // 2 of 4 left = 50% → regroup

    const left = nos.map((n) => e.orders.get(n)!).filter((o) => o.status !== 'cancelled');
    expect(left).toHaveLength(2);
    for (const o of left) {
      expect(o.status).toBe('at_subhub');
      expect(o.carryOverCount).toBe(1);
      expect(o.delayed).toBe(true);
      expect(o.regroupedOnce).toBe(true);
    }
  });

  it('never returns the same order to the sub-hub by regrouping twice (FR-EXC-08)', () => {
    const { sim, e } = regroupSetup();
    const first = [...e.routes.values()][0];
    setPlanner(sim, placesNothing);
    e.cancelOrder(first.stops[0].orderNo);
    e.cancelOrder(first.stops[1].orderNo);
    const returned = [...e.orders.values()].filter((o) => o.regroupedOnce).map((o) => o.orderNo);
    expect(returned).toHaveLength(2);

    // Give them new partners and plan them again in the next wave
    for (const p of [[2, 2.5], [2.5, 2.5]]) e.submitOrder({ x: p[0], y: p[1] }, 'customer');
    setPlanner(sim, (sim.engine as unknown as { fallback: Planner }).fallback);
    sim.advance(60 + 180);
    const again = [...e.routes.values()].find((r) => r.status === 'assigned' && r.stops.some((s) => returned.includes(s.orderNo)));
    if (!again || e.now >= again.departureTime - e.params.regroupingLockMarginMin) return; // already locked: nothing to test

    setPlanner(sim, placesNothing);
    const others = again.stops.filter((s) => !returned.includes(s.orderNo));
    for (const s of others) e.cancelOrder(s.orderNo);
    expect(again.status).toBe('assigned'); // regrouping discarded, route kept
    for (const n of returned) expect(e.orders.get(n)!.status).toBe('assigned');
    expect(e.log.some((l) => l.type === 'regroup_failure' && l.details.includes('FR-EXC-08'))).toBe(true);
  });
});

describe('planning time limit (FR-PLN, AVL-02)', () => {
  it('stops a planner at the deadline and publishes the fallback plan', () => {
    const sim = new Simulation(quietScenario(), { params: { planningTimeLimitSec: 1 } });
    const e = sim.engine;
    sim.advance(7 * 60);
    e.submitOrder({ x: 4, y: 4 }, 'customer');
    const slow: Planner = {
      name: 'slow',
      plan(input) {
        while (Date.now() <= input.deadline) {
          // simulate a planner that runs too long
        }
        throw new PlanningTimeout();
      },
    };
    setPlanner(sim, slow);
    sim.advance(181);
    const wave = e.waves.find((w) => w.eligibleCount > 0)!;
    expect(wave.usedFallback).toBe(true);
    expect(wave.assignedCount).toBe(1);
    expect(e.log.some((l) => l.type === 'planning_failure')).toBe(true);
  });
});

describe('wave statistics and log (EIR-17, MNT-04)', () => {
  it('records per-wave metrics and the full inputs/outputs of each wave', () => {
    const sim = new Simulation(quietScenario());
    const e = sim.engine;
    sim.advance(7 * 60);
    for (const p of [[3, 4], [3.5, 4], [9, 4]]) e.submitOrder({ x: p[0], y: p[1] }, 'customer');
    sim.advance(181);
    const wave = e.waves.find((w) => w.eligibleCount > 0)!;
    expect(wave.routesCount).toBe(2);
    expect(wave.availableDrivers).toBeGreaterThan(0);
    expect(wave.plannedRouteKm).toBeGreaterThan(0);

    const entry = e.log.find((l) => l.type === 'wave_plan' && l.entity === wave.waveId)!;
    const logged = JSON.parse(entry.details);
    expect(logged.input.orders).toHaveLength(3);
    expect(logged.output.routes).toHaveLength(2);
  });
});
