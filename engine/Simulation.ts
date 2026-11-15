import { DecisionEngine } from './DecisionEngine.ts';
import type { Params } from './params.ts';
import type { Scenario } from './scenario.ts';
import { DriverSimulator } from './simulators/DriverSimulator.ts';
import { OrderSimulator } from './simulators/OrderSimulator.ts';

/**
 * Combines the simulation clock, the engine and the two simulators (F6).
 * advance(dt) moves in steps of at most 1 minute and stops exactly at each wave time to run the wave.
 *
 * Order of processing in one step:
 *   move drivers → advance clock → create orders → scheduled cancellations → middle-mile arrivals → driver duty status → (at a wave time) wave
 */
export class Simulation {
  readonly engine: DecisionEngine;
  readonly orderSim: OrderSimulator;
  readonly driverSim: DriverSimulator;

  constructor(scenario: Scenario, opts: { params?: Partial<Params>; plannerName?: string } = {}) {
    this.engine = new DecisionEngine(scenario, opts);
    this.orderSim = new OrderSimulator(this.engine, scenario);
    this.driverSim = new DriverSimulator(this.engine);
  }

  get now(): number {
    return this.engine.now;
  }

  /** Advance the simulation by dtMin minutes */
  advance(dtMin: number): void {
    const e = this.engine;
    const target = e.now + dtMin;
    if (e.now === 0 && e.waves.length === 0 && e.nextWaveTime === 0) e.runWave(0);
    while (e.now < target - 1e-9) {
      const t0 = e.now;
      const t1 = Math.min(target, t0 + 1, e.nextWaveTime);
      this.driverSim.advance(t0, t1);
      e.now = t1;
      this.orderSim.generate(t0, t1);
      this.orderSim.processCancels(t1);
      e.processArrivals(t1);
      e.refreshDuty(t1, t1 - t0);
      if (t1 >= e.nextWaveTime - 1e-9) e.runWave(e.nextWaveTime);
    }
  }
}
