import { describe, expect, it } from 'vitest';
import { Simulation, type Planner, type PlanningInput } from '../../engine/index.ts';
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
});
