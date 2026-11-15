/**
 * SRS 3.5.3 Parameters. Every value must be changeable without code changes (MNT-03).
 * Values outside the allowed range are rejected.
 */
export interface Params {
  middleMileLeadTimeMin: number;
  waveIntervalMin: number;
  maxRouteDurationMin: number;
  shiftOverrunMin: number;
  defaultCapacity: number;
  loadingTimeMin: number;
  serviceTimeMin: number;
  speedKmh: number;
  zoneRadiusKm: number;
  regroupingThreshold: number; // 0~1
  regroupingLockMarginMin: number;
  regroupingTimeLimitSec: number;
  planningTimeLimitSec: number;
  starvationThreshold: number;
}

export interface ParamSpec {
  key: keyof Params;
  label: string;
  unit: string;
  min: number;
  max: number;
  integer?: boolean;
}

export const PARAM_SPECS: ParamSpec[] = [
  { key: 'middleMileLeadTimeMin', label: 'Middle-mile lead time', unit: 'min', min: 0, max: 1440 },
  { key: 'waveIntervalMin', label: 'Wave interval', unit: 'min', min: 30, max: 240 },
  { key: 'maxRouteDurationMin', label: 'Maximum route duration', unit: 'min', min: 30, max: 240 },
  { key: 'shiftOverrunMin', label: 'Shift overrun allowance', unit: 'min', min: 0, max: 60 },
  { key: 'defaultCapacity', label: 'Default driver capacity', unit: 'orders', min: 1, max: 30, integer: true },
  { key: 'loadingTimeMin', label: 'Loading time', unit: 'min', min: 1, max: 30 },
  { key: 'serviceTimeMin', label: 'Service time per stop', unit: 'min', min: 0, max: 10 },
  { key: 'speedKmh', label: 'Average travel speed', unit: 'km/h', min: 10, max: 60 },
  { key: 'zoneRadiusKm', label: 'Service zone radius', unit: 'km', min: 1, max: 10 },
  { key: 'regroupingThreshold', label: 'Regrouping threshold', unit: 'ratio', min: 0, max: 1 },
  { key: 'regroupingLockMarginMin', label: 'Regrouping lock margin', unit: 'min', min: 1, max: 120 },
  { key: 'regroupingTimeLimitSec', label: 'Regrouping time limit', unit: 's', min: 1, max: 10 },
  { key: 'planningTimeLimitSec', label: 'Planning time limit', unit: 's', min: 1, max: 60 },
  { key: 'starvationThreshold', label: 'Starvation threshold', unit: 'carry-overs', min: 1, max: 10, integer: true },
];

export const DEFAULT_PARAMS: Params = {
  middleMileLeadTimeMin: 180,
  waveIntervalMin: 60,
  maxRouteDurationMin: 120,
  shiftOverrunMin: 30,
  defaultCapacity: 10,
  loadingTimeMin: 5,
  serviceTimeMin: 2,
  speedKmh: 30,
  zoneRadiusKm: 4,
  regroupingThreshold: 0.5,
  regroupingLockMarginMin: 10,
  regroupingTimeLimitSec: 3,
  planningTimeLimitSec: 10,
  starvationThreshold: 3,
};

/** Returns a list of error messages for invalid values. An empty list means OK. */
export function validateParams(p: Partial<Params>): string[] {
  const errors: string[] = [];
  for (const spec of PARAM_SPECS) {
    const v = p[spec.key];
    if (v === undefined) continue;
    if (typeof v !== 'number' || Number.isNaN(v)) errors.push(`${spec.label}: not a number`);
    else if (v < spec.min || v > spec.max) errors.push(`${spec.label}: must be between ${spec.min} and ${spec.max}`);
    else if (spec.integer && !Number.isInteger(v)) errors.push(`${spec.label}: must be an integer`);
  }
  const merged = { ...DEFAULT_PARAMS, ...p };
  // SRS: the regrouping lock margin must be greater than the loading time
  if (merged.regroupingLockMarginMin <= merged.loadingTimeMin) {
    errors.push('Regrouping lock margin must be greater than Loading time');
  }
  return errors;
}
