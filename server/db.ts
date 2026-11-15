import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_PARAMS, type EngineEvent, type Params, type Scenario, type Shift } from '../engine/index.ts';
import { hashPassword } from './auth.ts';

/**
 * SQLite storage (SRS 3.3 Logical Database Requirements).
 * Uses the built-in node:sqlite module, so nothing extra has to be installed.
 *
 * - Configuration data (accounts, drivers, shifts, parameters) survives a run reset.
 * - Run data (orders, waves, routes, stops, event log) is deleted when the run is reset.
 */
export class Database {
  readonly db: DatabaseSync;
  private queue: EngineEvent[] = [];

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.db.exec(SCHEMA);
    this.migrate();
  }

  /** Adds columns introduced after a database was first created, so old data/sdds.db files keep working */
  private migrate(): void {
    const cols = new Set((this.db.prepare('PRAGMA table_info(wave)').all() as Array<{ name: string }>).map((c) => c.name));
    const add: Array<[string, string]> = [
      ['available_drivers', 'INTEGER'],
      ['routes_count', 'INTEGER'],
      ['deadhead_km', 'REAL'],
      ['route_km', 'REAL'],
      ['used_fallback', 'INTEGER'],
    ];
    for (const [name, type] of add) if (!cols.has(name)) this.db.exec(`ALTER TABLE wave ADD COLUMN ${name} ${type}`);
  }

  // ───────────── Initial data ─────────────

  /** On the first start, insert the scenario's sub-hubs and drivers and the default accounts */
  seedIfEmpty(scenario: Scenario): { created: boolean } {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM account').get() as { n: number };
    if (row.n > 0) return { created: false };
    this.db.exec('BEGIN');
    try {
      const insHub = this.db.prepare('INSERT INTO subhub (hub_id, name, x, y, zone_radius_km) VALUES (?, ?, ?, ?, ?)');
      const params = { ...DEFAULT_PARAMS, ...scenario.params };
      for (const h of scenario.hubs) insHub.run(h.hubId, h.name, h.x, h.y, params.zoneRadiusKm);
      for (const d of scenario.drivers) {
        this.insertDriver({ driverId: d.driverId, name: d.name, capacity: d.capacity, homeHubId: d.startHubId, password: 'driver1234', shifts: d.shifts });
      }
      this.db.prepare("INSERT INTO account (user_id, role, password_hash) VALUES ('admin', 'admin', ?)").run(hashPassword('admin1234'));
      this.saveParams(params);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return { created: true };
  }

  // ───────────── Accounts / drivers ─────────────

  getAccount(userId: string): { user_id: string; role: 'admin' | 'driver'; password_hash: string; driver_id: string | null } | undefined {
    return this.db.prepare('SELECT user_id, role, password_hash, driver_id FROM account WHERE user_id = ?').get(userId) as never;
  }

  insertDriver(d: { driverId: string; name: string; capacity: number; homeHubId: string; password: string; shifts: Shift[] }): void {
    this.db.prepare('INSERT INTO driver (driver_id, name, capacity, active, status, home_hub_id) VALUES (?, ?, ?, 1, ?, ?)').run(d.driverId, d.name, d.capacity, 'off_duty', d.homeHubId);
    this.db.prepare("INSERT INTO account (user_id, role, password_hash, driver_id) VALUES (?, 'driver', ?, ?)").run(d.driverId, hashPassword(d.password), d.driverId);
    this.saveShifts(d.driverId, d.shifts);
  }

  loadDrivers(): Array<{ driverId: string; name: string; capacity: number; active: boolean; homeHubId: string; shifts: Shift[] }> {
    const rows = this.db.prepare('SELECT driver_id, name, capacity, active, home_hub_id FROM driver ORDER BY driver_id').all() as Array<{ driver_id: string; name: string; capacity: number; active: number; home_hub_id: string }>;
    const shiftStmt = this.db.prepare('SELECT day_of_week, start_time, end_time FROM shift WHERE driver_id = ? ORDER BY day_of_week');
    return rows.map((r) => ({
      driverId: r.driver_id,
      name: r.name,
      capacity: r.capacity,
      active: r.active === 1,
      homeHubId: r.home_hub_id,
      shifts: (shiftStmt.all(r.driver_id) as Array<{ day_of_week: number; start_time: string; end_time: string }>).map((s) => ({ dayOfWeek: s.day_of_week, start: s.start_time, end: s.end_time })),
    }));
  }

  updateDriverConfig(driverId: string, patch: { capacity?: number; active?: boolean }): void {
    if (patch.capacity !== undefined) this.db.prepare('UPDATE driver SET capacity = ? WHERE driver_id = ?').run(patch.capacity, driverId);
    if (patch.active !== undefined) this.db.prepare('UPDATE driver SET active = ? WHERE driver_id = ?').run(patch.active ? 1 : 0, driverId);
  }

  saveShifts(driverId: string, shifts: Shift[]): void {
    this.db.prepare('DELETE FROM shift WHERE driver_id = ?').run(driverId);
    const ins = this.db.prepare('INSERT INTO shift (driver_id, day_of_week, start_time, end_time) VALUES (?, ?, ?, ?)');
    for (const s of shifts) ins.run(driverId, s.dayOfWeek, s.start, s.end);
  }

  // ───────────── Parameters ─────────────

  loadParams(): Partial<Params> {
    const rows = this.db.prepare('SELECT name, value FROM parameter').all() as Array<{ name: string; value: number }>;
    return Object.fromEntries(rows.map((r) => [r.name, r.value]));
  }

  saveParams(p: Partial<Params>): void {
    const stmt = this.db.prepare(
      "INSERT INTO parameter (name, value, last_modified) VALUES (?, ?, datetime('now')) ON CONFLICT(name) DO UPDATE SET value = excluded.value, last_modified = excluded.last_modified",
    );
    for (const [k, v] of Object.entries(p)) stmt.run(k, v as number);
  }

  // ───────────── Run data ─────────────

  clearRunData(): void {
    this.queue = [];
    this.db.exec('DELETE FROM stop; DELETE FROM route; DELETE FROM wave; DELETE FROM orders; DELETE FROM event_log;');
  }

  /** Collect engine events and save them in one transaction in flush() */
  enqueue(e: EngineEvent): void {
    this.queue.push(e);
  }

  flush(): void {
    if (this.queue.length === 0) return;
    const events = this.queue;
    this.queue = [];
    // For the same order/route/driver only the latest state is saved
    const latest = new Map<string, EngineEvent>();
    const appendOnly: EngineEvent[] = [];
    for (const e of events) {
      if (e.kind === 'order') latest.set(`o:${e.order.orderNo}`, e);
      else if (e.kind === 'route') latest.set(`r:${e.route.routeId}`, e);
      else if (e.kind === 'driver') latest.set(`d:${e.driver.driverId}`, e);
      else appendOnly.push(e);
    }
    const upOrder = this.db.prepare(`INSERT INTO orders (order_no, x, y, created_at, hub_id, hub_arrival_at, status, delayed, stalled, carry_over_count, cancelled_at, delivered_at, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(order_no) DO UPDATE SET status=excluded.status, delayed=excluded.delayed, stalled=excluded.stalled,
        carry_over_count=excluded.carry_over_count, cancelled_at=excluded.cancelled_at, delivered_at=excluded.delivered_at`);
    const upRoute = this.db.prepare(`INSERT INTO route (route_id, wave_id, hub_id, driver_id, original_size, departure_time, estimated_end_time, deadhead_km, route_km, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(route_id) DO UPDATE SET estimated_end_time=excluded.estimated_end_time, route_km=excluded.route_km, status=excluded.status`);
    const delStops = this.db.prepare('DELETE FROM stop WHERE route_id = ?');
    const insStop = this.db.prepare('INSERT INTO stop (route_id, sequence_no, order_no, estimated_arrival, actual_arrival) VALUES (?, ?, ?, ?, ?)');
    const insWave = this.db.prepare('INSERT OR REPLACE INTO wave (wave_id, wave_time, eligible_count, assigned_count, carried_over_count, planning_duration_ms, available_drivers, routes_count, deadhead_km, route_km, used_fallback) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const upDriver = this.db.prepare('UPDATE driver SET status = ?, x = ?, y = ? WHERE driver_id = ?');
    const insLog = this.db.prepare('INSERT INTO event_log (timestamp, type, entity, details) VALUES (?, ?, ?, ?)');

    this.db.exec('BEGIN');
    try {
      for (const e of [...appendOnly.filter((x) => x.kind === 'wave'), ...latest.values(), ...appendOnly.filter((x) => x.kind === 'log')]) {
        if (e.kind === 'order') {
          const o = e.order;
          upOrder.run(o.orderNo, o.location.x, o.location.y, o.createdAt, o.hubId, o.hubArrivalAt, o.status, o.delayed ? 1 : 0, o.stalled ? 1 : 0, o.carryOverCount, o.cancelledAt ?? null, o.deliveredAt ?? null, o.source);
        } else if (e.kind === 'route') {
          const r = e.route;
          upRoute.run(r.routeId, r.waveId, r.hubId, r.driverId, r.originalSize, r.departureTime, r.estimatedEndTime, r.deadheadKm, r.routeKm, r.status);
          delStops.run(r.routeId);
          for (const s of r.stops) insStop.run(r.routeId, s.sequenceNo, s.orderNo, s.estimatedArrival, s.actualArrival ?? null);
        } else if (e.kind === 'wave') {
          const w = e.wave;
          insWave.run(w.waveId, w.waveTime, w.eligibleCount, w.assignedCount, w.carriedOverCount, w.planningDurationMs, w.availableDrivers, w.routesCount, w.plannedDeadheadKm, w.plannedRouteKm, w.usedFallback ? 1 : 0);
        } else if (e.kind === 'driver') {
          const d = e.driver;
          upDriver.run(d.status, d.location.x, d.location.y, d.driverId);
        } else {
          insLog.run(e.entry.timestamp, e.entry.type, e.entry.entity, e.entry.details);
        }
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS subhub (
  hub_id TEXT PRIMARY KEY, name TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, zone_radius_km REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS driver (
  driver_id TEXT PRIMARY KEY, name TEXT NOT NULL, capacity INTEGER NOT NULL DEFAULT 10,
  active INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'off_duty',
  x REAL, y REAL, home_hub_id TEXT
);
CREATE TABLE IF NOT EXISTS shift (
  driver_id TEXT NOT NULL REFERENCES driver(driver_id), day_of_week INTEGER NOT NULL,
  start_time TEXT NOT NULL, end_time TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  order_no TEXT PRIMARY KEY, x REAL NOT NULL, y REAL NOT NULL, created_at REAL NOT NULL,
  hub_id TEXT NOT NULL, hub_arrival_at REAL NOT NULL, status TEXT NOT NULL,
  delayed INTEGER NOT NULL DEFAULT 0, stalled INTEGER NOT NULL DEFAULT 0, carry_over_count INTEGER NOT NULL DEFAULT 0,
  cancelled_at REAL, delivered_at REAL, source TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS wave (
  wave_id TEXT PRIMARY KEY, wave_time REAL NOT NULL, eligible_count INTEGER, assigned_count INTEGER,
  carried_over_count INTEGER, planning_duration_ms INTEGER,
  available_drivers INTEGER, routes_count INTEGER, deadhead_km REAL, route_km REAL, used_fallback INTEGER
);
CREATE TABLE IF NOT EXISTS route (
  route_id TEXT PRIMARY KEY, wave_id TEXT, hub_id TEXT, driver_id TEXT, original_size INTEGER,
  departure_time REAL, estimated_end_time REAL, deadhead_km REAL, route_km REAL, status TEXT
);
CREATE TABLE IF NOT EXISTS stop (
  route_id TEXT NOT NULL, sequence_no INTEGER NOT NULL, order_no TEXT NOT NULL,
  estimated_arrival REAL, actual_arrival REAL, PRIMARY KEY (route_id, sequence_no)
);
CREATE TABLE IF NOT EXISTS parameter (
  name TEXT PRIMARY KEY, value REAL NOT NULL, unit TEXT, last_modified TEXT
);
CREATE TABLE IF NOT EXISTS account (
  user_id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK (role IN ('driver', 'admin')),
  password_hash TEXT NOT NULL, driver_id TEXT REFERENCES driver(driver_id)
);
CREATE TABLE IF NOT EXISTS event_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp REAL NOT NULL, type TEXT NOT NULL, entity TEXT, details TEXT
);
`;
