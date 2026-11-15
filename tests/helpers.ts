import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Scenario } from '../engine/index.ts';

export function loadDefaultScenario(): Scenario {
  return JSON.parse(readFileSync(join(import.meta.dirname, '..', 'config', 'default-scenario.json'), 'utf8')) as Scenario;
}

/** Default scenario without random orders, so a test controls every order itself */
export function quietScenario(): Scenario {
  return { ...loadDefaultScenario(), demandPerHour: Array(24).fill(0), cancellationShare: 0, outOfZoneShare: 0 };
}
