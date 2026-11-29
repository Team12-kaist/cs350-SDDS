import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Simulation, computeStats } from '../engine/index.ts';

try {
  const { values } = parseArgs({
    options: {
      days: { type: 'string', default: '7' },
      seed: { type: 'string' },
    },
  });
  const days = Number(values.days);
  if (!Number.isFinite(days) || days <= 0 || !Number.isFinite(days * 1440)) {
    throw new Error('--days must be a positive finite number');
  }

  const scenario = JSON.parse(readFileSync(new URL('../config/default-scenario.json', import.meta.url), 'utf8'));
  if (values.seed !== undefined) {
    const seed = Number(values.seed);
    if (values.seed.trim() === '' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
      throw new Error('--seed must be an integer between 0 and 4294967295');
    }
    scenario.seed = seed;
  }

  const sim = new Simulation(scenario);
  sim.advance(days * 1440);
  const stats = computeStats(sim.engine);
  const carryOverPercent = stats.wavesWithCarryOverShare === null
    ? 'N/A'
    : (stats.wavesWithCarryOverShare * 100).toFixed(2) + '%';
  const savedPercent = stats.savedPercent === null ? 'N/A' : stats.savedPercent.toFixed(2) + '%';

  console.log(`Simulated days: ${days}, seed: ${scenario.seed}`);
  console.log(`Waves with carry-over: ${stats.wavesWithCarryOver}/${stats.wavesTotal} (${carryOverPercent})`);
  console.log(`Total travel distance: ${stats.totalKm.toFixed(2)} km`);
  console.log(`Baseline distance: ${stats.baselineKm.toFixed(2)} km`);
  console.log(`Distance saved: ${savedPercent}`);
  console.log(`Orders accepted: ${stats.ordersAccepted}, delivered: ${stats.ordersDelivered}, cancelled: ${stats.ordersCancelled}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
