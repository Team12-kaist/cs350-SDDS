import type { MapService } from '../map/MapService.ts';
import type { Params } from '../params.ts';
import type { Order, Route, SubHub, Point } from '../types.ts';

/** FR-EXC-09, FR-PLN-10: ties may be broken by distance or order number. */
export function compareOrderPriority(a: Order, b: Order): number {
  return Number(b.stalled) - Number(a.stalled) || b.carryOverCount - a.carryOverCount || a.createdAt - b.createdAt;
}

/** A driver who can be assigned at the wave (FR-PLN-03) */
export interface AvailableDriver {
  driverId: string;
  location: Point;
  capacity: number;
  shiftEnd: number; // absolute end time of the current shift
}

/**
 * Input of wave planning: a snapshot at the wave start time (decision D3).
 * A Planner must not modify its input.
 */
export interface PlanningInput {
  waveId: string;
  waveTime: number;
  /** Eligible orders sorted by priority (Stalled → most carry-overs → oldest) */
  orders: ReadonlyArray<Order>;
  drivers: ReadonlyArray<AvailableDriver>;
  hubs: ReadonlyArray<SubHub>;
  params: Params;
  map: MapService;
  /**
   * Time (Date.now() in ms) by which the planner must finish. Long-running planners must check it
   * regularly and throw PlanningTimeout when it has passed, so the engine can switch to the fallback (AVL-02).
   */
  deadline: number;
}

export class PlanningTimeout extends Error {
  constructor() {
    super('planning time limit exceeded');
    this.name = 'PlanningTimeout';
  }
}

export interface PlanOutput {
  routes: Route[];
  /** Orders not assigned in this wave → carried over (FR-EXC-01) */
  unassigned: string[];
}

/**
 * Planning algorithm interface (MNT-01).
 * A better algorithm implements this interface and is registered in engine/planning/index.ts.
 */
export interface Planner {
  readonly name: string;
  plan(input: PlanningInput): PlanOutput;
}
