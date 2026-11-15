/**
 * Types of the data the server sends. They are derived from the server's view functions,
 * so the client and server always agree (import type is erased at build time).
 */
import type { adminView, driverView, mapInfo, orderStatusView } from '../../server/views.ts';

export type AdminView = ReturnType<typeof adminView>;
export type DriverView = NonNullable<ReturnType<typeof driverView>>;
export type MapInfo = ReturnType<typeof mapInfo>;
export type OrderStatusView = NonNullable<ReturnType<typeof orderStatusView>>;
export type RouteView = AdminView['routes'][number];
export type OrderView = AdminView['orders'][number];
export type DriverRow = AdminView['drivers'][number];
export type Point = { x: number; y: number };

export type Me = { userId: string; role: 'admin' | 'driver'; driverId: string | null };

export const ORDER_STATUS_LABEL: Record<string, string> = {
  received: 'Received',
  in_transit: 'In transit to sub-hub',
  at_subhub: 'At sub-hub',
  assigned: 'Assigned',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export const DRIVER_STATUS_LABEL: Record<string, string> = {
  off_duty: 'Off duty',
  idle: 'Idle',
  heading_to_hub: 'Heading to sub-hub',
  loading: 'Loading',
  delivering: 'Delivering',
};
