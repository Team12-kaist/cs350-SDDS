import { Simulation, type Scenario } from '../engine/index.ts';
import type { Database } from './db.ts';

export type Mode = 'simulation' | 'manual';

/**
 * Runs the simulation (FR-SIM-01, SRS 2.2.1).
 * - start / pause / resume / reset, speed (1×–600×), seed
 * - simulation mode: accelerated clock, the Order Simulator creates orders
 * - manual mode: real speed (1×), orders are entered by hand
 */
export class SimRunner {
  sim!: Simulation;
  running = false;
  speed = 60; // 60× = 1 real minute is 1 simulated hour (PR-05)
  mode: Mode = 'simulation';
  seed: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private readonly baseScenario: Scenario;
  private readonly db: Database;
  private readonly onTick: () => void;

  constructor(baseScenario: Scenario, db: Database, onTick: () => void) {
    this.baseScenario = baseScenario;
    this.db = db;
    this.onTick = onTick;
    this.seed = baseScenario.seed;
    this.reset();
  }

  /** Create a new run from the drivers, shifts and parameters in the database. Run data is deleted. */
  reset(seed?: number): void {
    this.pause();
    if (seed !== undefined) this.seed = seed;
    this.db.clearRunData();
    const drivers = this.db.loadDrivers();
    const scenario: Scenario = {
      ...this.baseScenario,
      seed: this.seed,
      drivers: drivers.map((d) => ({ driverId: d.driverId, name: d.name, capacity: d.capacity, startHubId: d.homeHubId, shifts: d.shifts })),
    };
    this.sim = new Simulation(scenario, { params: this.db.loadParams() });
    for (const d of drivers) if (!d.active) this.sim.engine.updateDriver(d.driverId, { active: false });
    this.sim.orderSim.enabled = this.mode === 'simulation';
    this.sim.engine.onEvent((e) => this.db.enqueue(e));
    this.sim.engine.addLog('run_reset', 'Simulation', `seed=${this.seed}`);
    this.db.flush();
  }

  start(): void {
    if (this.timer) return;
    this.running = true;
    this.lastTick = Date.now();
    this.timer = setInterval(() => this.tick(), 200);
  }

  pause(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.running = false;
  }

  setSpeed(speed: number): void {
    if (!(speed >= 1 && speed <= 600)) throw new Error('Speed must be between 1 and 600');
    this.speed = this.mode === 'manual' ? 1 : speed;
  }

  setMode(mode: Mode): void {
    this.mode = mode;
    this.sim.orderSim.enabled = mode === 'simulation';
    if (mode === 'manual') this.speed = 1;
  }

  private tick(): void {
    const now = Date.now();
    const realSec = (now - this.lastTick) / 1000;
    this.lastTick = now;
    // speed× : 1 real second = speed simulated seconds = speed/60 simulated minutes
    this.sim.advance((realSec * this.speed) / 60);
    this.db.flush();
    this.onTick();
  }
}
