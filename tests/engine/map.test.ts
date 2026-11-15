import { describe, expect, it } from 'vitest';
import { GridMap } from '../../engine/index.ts';

describe('GridMap (F8)', () => {
  const map = new GridMap(12, 12, 0.5);

  it('snaps a location to the nearest road intersection', () => {
    expect(map.snap({ x: 3.2, y: 4.1 })).toEqual({ x: 3, y: 4 });
    expect(map.snap({ x: 12.9, y: -1 })).toEqual({ x: 12, y: 0 });
  });

  it('returns the shortest road distance and travel time (FR-MAP-02)', () => {
    expect(map.distanceKm({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(7);
    expect(map.travelTimeMin({ x: 0, y: 0 }, { x: 3, y: 4 }, 30)).toBe(14);
  });

  it('returns a road path that starts and ends at the two locations (FR-MAP-03)', () => {
    const path = map.path({ x: 1, y: 1 }, { x: 4, y: 3 });
    expect(path[0]).toEqual({ x: 1, y: 1 });
    expect(path.at(-1)).toEqual({ x: 4, y: 3 });
  });
});
