import { expect, it } from 'vitest';
import { Simulation } from '../../engine/index.ts';
import { quietScenario } from '../helpers.ts';

function priorityScenario(driverCount: number) {
  const scenario = quietScenario();
  scenario.drivers = scenario.drivers.slice(0, driverCount).map((driver) => ({
    ...driver,
    capacity: 2,
    shifts: [{ dayOfWeek: 0, start: '04:00', end: '12:00' }],
  }));
  const sim = new Simulation(scenario, { params: { middleMileLeadTimeMin: 0 } });
  const submit = (x: number) => {
    const result = sim.engine.submitOrder({ x, y: 3 }, 'customer');
    if (!result.ok) throw new Error(result.reason);
    return result.order;
  };
  return { sim, submit };
}

it('keeps stalled orders ahead of nearby new orders and leaves a driver for the next hub (FR-PLN-10, FR-EXC-09)', () => {
  const { sim, submit } = priorityScenario(2);
  sim.advance(1);
  const seed = submit(3);
  sim.advance(1);
  const distant = submit(1);
  sim.advance(1);
  const otherHub = submit(9);
  sim.advance(178); // Three waves without drivers.
  expect([seed, distant, otherHub].every((order) => order.stalled)).toBe(true);
  const nearby = submit(3.5);
  sim.advance(59); // Both drivers start at 04:00.

  expect(seed.routeId).toBeDefined();
  expect(distant.routeId).toBe(seed.routeId);
  expect(otherHub.status).toBe('assigned');
  expect(nearby.status).toBe('at_subhub');
});

it('fills the last slot with the older order when carry-over counts are equal (FR-PLN-10)', () => {
  const { sim, submit } = priorityScenario(1);
  sim.advance(181);
  const seed = submit(3);
  sim.advance(1);
  const older = submit(1);
  sim.advance(1);
  const nearby = submit(3.5);
  sim.advance(57);

  expect(seed.status).toBe('assigned');
  expect(older.routeId).toBe(seed.routeId);
  expect(nearby.status).toBe('at_subhub');
});
