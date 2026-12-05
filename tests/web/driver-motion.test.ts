import { expect, it } from 'vitest';
import { positionOnRoute, routeMotion } from '../../web/src/components/driverMotion.ts';

it('passes the stop before turning, even when a position update spans two legs', () => {
  const hub = { x: 2, y: 0 };
  const turn = { x: 2, y: 2 };
  const last = { x: 4, y: 2 };
  const route = {
    pickupPath: [{ x: 0, y: 0 }, hub],
    polyline: [hub, turn, last, turn],
    stops: [turn, last, turn].map(location => ({ location, delivered: false })),
  };
  const before = routeMotion(route, { x: 2, y: 1 }, 'delivery');
  route.stops[0].delivered = true;
  const after = routeMotion(route, { x: 3, y: 2 }, 'delivery');
  expect(positionOnRoute(after.path, (before.offset + after.offset) / 2)).toEqual(turn);
  expect(positionOnRoute(after.path, after.offset)).toEqual({ x: 3, y: 2 });
  // The same intersection occurs twice on this route.
  const finished = routeMotion(route, turn, 'finished');
  expect(finished.offset).toBe(8);
  expect(positionOnRoute(finished.path, finished.offset - 1)).toEqual({ x: 3, y: 2 });
  const pickup = routeMotion(route, { x: 1, y: 0 }, 'pickup');
  expect(positionOnRoute(pickup.path, pickup.offset)).toEqual({ x: 1, y: 0 });
});
