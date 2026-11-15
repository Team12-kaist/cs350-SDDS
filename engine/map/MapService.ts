import type { Point } from '../types.ts';

/**
 * Virtual Map Service interface (F8, MNT-02).
 * The Decision Engine and Driver Simulator get distances, times and paths only through this interface.
 * To switch to a real routing engine such as OSRM later, add a class that implements it.
 */
export interface MapService {
  readonly widthKm: number;
  readonly heightKm: number;
  readonly roadSpacingKm: number;
  /** Snap any location to the nearest point on the road network (an intersection) */
  snap(p: Point): Point;
  /** Shortest road distance (km), FR-MAP-02 */
  distanceKm(a: Point, b: Point): number;
  /** Travel time (min) = distance ÷ average speed, FR-MAP-02 */
  travelTimeMin(a: Point, b: Point, speedKmh: number): number;
  /** Road path to draw on the map (corner points, including a and b), FR-MAP-03 */
  path(a: Point, b: Point): Point[];
  contains(p: Point): boolean;
}
