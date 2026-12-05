import type { Point, RouteView } from '../types.ts';

const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

type MotionRoute = Pick<RouteView, 'pickupPath' | 'polyline'> & {
  stops: { location: Point; delivered: boolean }[];
};

export function routeMotion(route: MotionRoute, location: Point, phase: 'pickup' | 'delivery' | 'finished') {
  const path = [...route.pickupPath.slice(0, -1), ...route.polyline];
  const hub = route.polyline[0];
  let offset = distance(path[0], hub);
  if (phase === 'pickup') return { path, offset: offset - distance(location, hub) };

  let previous = hub;
  for (const stop of route.stops) {
    offset += distance(previous, stop.location);
    if (phase === 'delivery' && !stop.delivered) {
      offset -= distance(location, stop.location);
      break;
    }
    previous = stop.location;
  }
  return { path, offset };
}

export function positionOnRoute(path: Point[], offset: number): Point {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const length = distance(a, b);
    if (length > 0 && offset <= length) {
      const fraction = Math.max(0, offset) / length;
      return { x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction };
    }
    offset -= length;
  }
  return path[path.length - 1];
}
