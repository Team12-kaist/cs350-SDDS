import type { Params } from './params.ts';
import type { Shift } from './types.ts';

/**
 * Scenario format (virtual city + driver roster + demand). The actual values are in config/default-scenario.json.
 * SRS 2.2.2: the city layout and driver roster are defined in configuration data, not in code.
 */
export interface Scenario {
  name: string;
  seed: number;
  map: { widthKm: number; heightKm: number; roadSpacingKm: number };
  hubs: Array<{ hubId: string; name: string; x: number; y: number }>;
  drivers: Array<{
    driverId: string;
    name: string;
    capacity: number;
    startHubId: string; // location at shift start (decision D2)
    shifts: Shift[];
  }>;
  /** Orders per hour for each hour of the day (index 0 = 00:00 … 23 = 23:00), FR-SIM-02 */
  demandPerHour: number[];
  outOfZoneShare: number; // FR-SIM-03, default 0.02
  cancellationShare: number; // FR-SIM-03, default 0.03
  params?: Partial<Params>;
}

/** Shift list with the same hours (e.g. "07:00"–"16:00") on every day from Monday to Sunday */
export function everyDay(start: string, end: string): Shift[] {
  return Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, start, end }));
}
