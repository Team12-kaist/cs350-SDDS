import { DecisionEngine } from './DecisionEngine.ts';
import type { Params } from './params.ts';
import type { Scenario } from './scenario.ts';
import { DriverSimulator } from './simulators/DriverSimulator.ts';
import { OrderSimulator } from './simulators/OrderSimulator.ts';

/**
 * Combines the simulation clock, the engine and the two simulators (F6).
 * Drivers advance on simulation-second boundaries. Order demand is sampled once per
 * simulation minute. Fractional wave times are also processed exactly (REL-03).
 *
 * Order of processing in one step:
 *   move drivers → advance clock → create orders → scheduled cancellations → middle-mile arrivals → driver duty status → (at a wave time) wave
 */
export class Simulation {
  readonly engine: DecisionEngine;
  readonly orderSim: OrderSimulator;
  readonly driverSim: DriverSimulator;
  private elapsedSeconds = 0;
  private clockRoundoff = 0;
  private nextSecond = 1;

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
    if (!Number.isFinite(dtMin) || dtMin < 0) throw new RangeError('Expected finite, non-negative simulation minutes');
    // Retain sub-second input across callbacks without accumulating rounding drift.
    const increment = dtMin * 60 - this.clockRoundoff;
    const target = this.elapsedSeconds + increment;
    this.clockRoundoff = (target - this.elapsedSeconds) - increment;
    this.elapsedSeconds = target;
    if (e.now === 0 && e.waves.length === 0 && e.nextWaveTime === 0) e.runWave(0);
    while (true) {
      const t0 = e.now;
      const secondBoundary = this.nextSecond / 60;
      const t1 = Math.min(secondBoundary, e.nextWaveTime);
      if (t1 * 60 > target + 1e-8) break;
      this.driverSim.advance(t0, t1);
      e.now = t1;
      if (t1 === secondBoundary) {
        if (this.nextSecond % 60 === 0) this.orderSim.generate(t1 - 1, t1);
        this.nextSecond++;
      }
      this.orderSim.processCancels(t1);
      e.processArrivals(t1);
      // Shifts use HH:MM boundaries. Sample utilization once per minute.
      if (Number.isInteger(t1)) e.refreshDuty(t1, 1);
      if (t1 === e.nextWaveTime) e.runWave(t1);
    }
  }
}
