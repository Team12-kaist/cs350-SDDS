/**
 * Entities of SRS 3.3 (Logical Database Requirements) and states of SRS 3.5.3 as TypeScript types.
 * Time unit: simulated minutes (start of run = 0 = Monday 00:00). Distance unit: km.
 */

export interface Point {
  x: number; // km
  y: number; // km
}

/** SRS 3.5.3 Order states */
export type OrderStatus =
  | 'received'
  | 'in_transit' // In transit to sub-hub
  | 'at_subhub'
  | 'assigned'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type OrderSource = 'customer' | 'simulator' | 'admin';

export interface Order {
  orderNo: string; // random, non-sequential (FR-ORD-03, SEC-04)
  location: Point;
  createdAt: number;
  hubId: string;
  hubArrivalAt: number;
  status: OrderStatus;
  delayed: boolean; // flag: carried over at least once
  stalled: boolean; // flag: FR-EXC-09
  carryOverCount: number;
  regroupedOnce: boolean; // FR-EXC-08
  routeId?: string;
  cancelledAt?: number;
  deliveredAt?: number;
  source: OrderSource;
}

/** SRS 3.5.3 Driver states */
export type DriverStatus = 'off_duty' | 'idle' | 'heading_to_hub' | 'loading' | 'delivering';

export interface Shift {
  dayOfWeek: number; // 0 = Monday … 6 = Sunday
  start: string; // "HH:MM"
  end: string; // "HH:MM" (if not after start, the shift crosses midnight, FR-DRV-02)
}

export interface Driver {
  driverId: string;
  name: string;
  capacity: number;
  active: boolean;
  shifts: Shift[];
  status: DriverStatus;
  location: Point;
  currentRouteId?: string;
}

export type RouteStatus = 'assigned' | 'departed' | 'completed' | 'dissolved';

export interface Stop {
  sequenceNo: number;
  orderNo: string;
  location: Point;
  estimatedArrival: number;
  actualArrival?: number;
}

export interface Route {
  routeId: string;
  waveId: string;
  hubId: string;
  driverId: string;
  originalSize: number;
  createdByRegrouping: boolean;
  waveTime: number;
  hubArrivalTime: number; // expected time the driver arrives at the sub-hub
  departureTime: number;
  estimatedEndTime: number;
  deadheadKm: number;
  pickupOrigin?: Point; // actual driver position when the route was assigned
  routeKm: number;
  stops: Stop[];
  status: RouteStatus;
}

export interface Wave {
  waveId: string;
  waveTime: number;
  eligibleCount: number;
  assignedCount: number;
  carriedOverCount: number;
  planningDurationMs: number;
  usedFallback: boolean;
  availableDrivers: number;
  routesCount: number;
  plannedDeadheadKm: number;
  plannedRouteKm: number;
}

export interface SubHub {
  hubId: string;
  name: string;
  location: Point;
  zoneRadiusKm: number;
}

export interface EventLogEntry {
  timestamp: number;
  type: string;
  entity: string;
  details: string;
}
