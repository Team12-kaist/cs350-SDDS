import type { Point } from '../types.ts';
import type { MapService } from './MapService.ts';

/**
 * Grid road network (FR-MAP-01). Default 12 km × 12 km with roads every 500 m.
 * Every order/sub-hub location is snapped to the nearest intersection (decision D5),
 * so the shortest road distance is the Manhattan distance and a path has at most one corner.
 */
export class GridMap implements MapService {
  readonly widthKm: number;
  readonly heightKm: number;
  readonly roadSpacingKm: number;

  constructor(widthKm: number, heightKm: number, roadSpacingKm: number) {
    this.widthKm = widthKm;
    this.heightKm = heightKm;
    this.roadSpacingKm = roadSpacingKm;
  }

  snap(p: Point): Point {
    const s = this.roadSpacingKm;
    const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
    // Round to 3 decimals to avoid floating-point noise
    const r = (v: number) => Math.round(v * 1000) / 1000;
    return {
      x: r(clamp(Math.round(p.x / s) * s, this.widthKm)),
      y: r(clamp(Math.round(p.y / s) * s, this.heightKm)),
    };
  }

  distanceKm(a: Point, b: Point): number {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }

  travelTimeMin(a: Point, b: Point, speedKmh: number): number {
    return (this.distanceKm(a, b) / speedKmh) * 60;
  }

  path(a: Point, b: Point): Point[] {
    if (a.x === b.x || a.y === b.y) return [a, b];
    return [a, { x: b.x, y: a.y }, b];
  }

  contains(p: Point): boolean {
    return p.x >= 0 && p.y >= 0 && p.x <= this.widthKm && p.y <= this.heightKm;
  }
}

export const euclidean = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
export const samePoint = (a: Point, b: Point): boolean =>
  Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
