import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { statsToCsv, type Scenario, type Shift } from '../engine/index.ts';
import { createSession, destroySession, getSession, SESSION_COOKIE, verifyPassword, type Role, type Session } from './auth.ts';
import { Database } from './db.ts';
import { SimRunner, type Mode } from './runner.ts';
import { adminView, driverView, mapInfo, orderStatusView } from './views.ts';

/**
 * SDDS local server: engine, simulators, API, live updates (SSE) and the web files in one process.
 * Runs on a single demo PC (SRS 2.1.5, 3.6.1). No internet connection is needed.
 *
 * REL-05: Node.js handles one request at a time and every engine method is synchronous, so
 * wave planning, regrouping and cancellations never run concurrently; they are processed in arrival order.
 */

const ROOT = resolve(import.meta.dirname, '..');
const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '127.0.0.1'; // set HOST=0.0.0.0 to allow other PCs on the same network
const scenarioPath = process.env.SCENARIO ?? join(ROOT, 'config', 'default-scenario.json');
const scenario = JSON.parse(readFileSync(scenarioPath, 'utf8')) as Scenario;

const db = new Database(process.env.DB_FILE ?? join(ROOT, 'data', 'sdds.db'));
if (db.seedIfEmpty(scenario).created) {
  console.log('[db] Seeded initial data: admin / admin1234, drivers D01-D16 / driver1234');
}

// ───────────── Live updates (SSE): reflected within 2 s without reload (SRS 2.1.5, PR-04) ─────────────

interface Client {
  res: ServerResponse;
  session: Session;
}
const clients = new Set<Client>();
let lastBroadcast = 0;

function broadcast(force = false): void {
  const now = Date.now();
  if (!force && now - lastBroadcast < 500) return;
  lastBroadcast = now;
  let admin: string | null = null;
  for (const c of clients) {
    if (c.session.role === 'admin') {
      admin ??= JSON.stringify(adminView(runner));
      c.res.write(`data: ${admin}\n\n`);
    } else if (c.session.driverId) {
      c.res.write(`data: ${JSON.stringify(driverView(runner, c.session.driverId))}\n\n`);
    }
  }
}

const runner = new SimRunner(scenario, db, () => broadcast());

// ───────────── HTTP helpers ─────────────

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 100_000) throw new HttpError(413, 'Request too large');
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

function cookie(req: IncomingMessage, name: string): string | undefined {
  const raw = req.headers.cookie ?? '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

function requireRole(req: IncomingMessage, role: Role): Session {
  const s = getSession(cookie(req, SESSION_COOKIE));
  if (!s) throw new HttpError(401, 'Login required'); // SEC-01
  if (s.role !== role) throw new HttpError(403, 'Permission denied'); // SEC-02, SEC-03
  return s;
}

const num = (v: unknown, name: string): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new HttpError(400, `Invalid value for ${name}`);
  return n;
};

function parseShifts(v: unknown): Shift[] {
  if (!Array.isArray(v)) throw new HttpError(400, 'shifts must be an array');
  return v.map((s) => {
    const { dayOfWeek, start, end } = s as Shift;
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) throw new HttpError(400, 'dayOfWeek must be 0-6');
    if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) throw new HttpError(400, 'Times must be HH:MM');
    return { dayOfWeek, start, end };
  });
}

function openEventStream(req: IncomingMessage, res: ServerResponse, session: Session): void {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  const client = { res, session };
  clients.add(client);
  req.on('close', () => clients.delete(client));
  broadcast(true);
}

// ───────────── API ─────────────

async function handleApi(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  const method = req.method ?? 'GET';
  const e = runner.sim.engine;
  let m: RegExpExecArray | null;

  // ── Customer (no login) ──
  if (method === 'GET' && path === '/api/public/map') return send(res, 200, { ...mapInfo(e), zoneRadiusKm: e.params.zoneRadiusKm });

  if (method === 'POST' && path === '/api/public/orders/preview') {
    const b = await readJson(req);
    const p = e.previewOrder({ x: num(b.x, 'x'), y: num(b.y, 'y') });
    return send(res, 200, p.ok ? { ...p, targetWaveLabel: formatWave(p.targetWave) } : p);
  }

  if (method === 'POST' && (path === '/api/public/orders' || path === '/api/admin/orders')) {
    if (path === '/api/admin/orders') requireRole(req, 'admin'); // FR-ADM-01
    const b = await readJson(req);
    const loc = { x: num(b.x, 'x'), y: num(b.y, 'y') };
    const pv = e.previewOrder(loc);
    if (!pv.ok) return send(res, 422, pv); // EIR-02
    if (pv.delayed && b.confirmDelay !== true && path === '/api/public/orders') {
      return send(res, 409, { ok: false, needConfirm: true, reason: 'Delivery may be delayed because drivers are short. Do you want to continue?' }); // EIR-03
    }
    const r = e.submitOrder(loc, path === '/api/admin/orders' ? 'admin' : 'customer');
    db.flush();
    broadcast(true);
    if (!r.ok) return send(res, 422, r);
    return send(res, 201, { ok: true, orderNo: r.order.orderNo, hubId: r.order.hubId, delayed: r.delayed, targetWave: r.targetWave, targetWaveLabel: formatWave(r.targetWave) }); // EIR-04
  }

  if (method === 'GET' && (m = /^\/api\/public\/orders\/([A-Z0-9]{4,16})$/.exec(path))) {
    const v = orderStatusView(e, m[1]);
    return v ? send(res, 200, v) : send(res, 404, { message: 'Order not found' });
  }

  if (method === 'POST' && (m = /^\/api\/public\/orders\/([A-Z0-9]{4,16})\/cancel$/.exec(path))) {
    const r = e.cancelOrder(m[1]);
    db.flush();
    broadcast(true);
    return send(res, r.ok ? 200 : 409, r);
  }

  // ── Login ──
  if (method === 'POST' && path === '/api/auth/login') {
    const b = await readJson(req);
    const acc = db.getAccount(String(b.userId ?? ''));
    if (!acc || !verifyPassword(String(b.password ?? ''), acc.password_hash)) {
      return send(res, 401, { message: 'Invalid ID or password' });
    }
    const s = createSession(acc.user_id, acc.role, acc.driver_id ?? undefined);
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${s.token}; HttpOnly; SameSite=Strict; Path=/`);
    return send(res, 200, { userId: s.userId, role: s.role, driverId: s.driverId ?? null });
  }
  if (method === 'POST' && path === '/api/auth/logout') {
    destroySession(cookie(req, SESSION_COOKIE));
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    return send(res, 200, { ok: true });
  }
  if (method === 'GET' && path === '/api/auth/me') {
    const s = getSession(cookie(req, SESSION_COOKIE));
    return s ? send(res, 200, { userId: s.userId, role: s.role, driverId: s.driverId ?? null }) : send(res, 401, { message: 'Login required' });
  }

  // ── Driver console ──
  if (method === 'GET' && path === '/api/driver/events') {
    return openEventStream(req, res, requireRole(req, 'driver'));
  }
  if (method === 'PUT' && path === '/api/driver/settings') {
    const s = requireRole(req, 'driver');
    const b = await readJson(req);
    const patch: { capacity?: number; shifts?: Shift[] } = {};
    if (b.capacity !== undefined) patch.capacity = num(b.capacity, 'capacity');
    if (b.shifts !== undefined) patch.shifts = parseShifts(b.shifts);
    try {
      e.updateDriver(s.driverId!, patch); // FR-DRV-02~04
    } catch (err) {
      throw new HttpError(400, (err as Error).message);
    }
    if (patch.capacity !== undefined) db.updateDriverConfig(s.driverId!, { capacity: patch.capacity });
    if (patch.shifts) db.saveShifts(s.driverId!, patch.shifts);
    broadcast(true);
    return send(res, 200, { ok: true });
  }

  // ── Admin dashboard ──
  if (path.startsWith('/api/admin/')) {
    requireRole(req, 'admin');
    if (method === 'GET' && path === '/api/admin/events') return openEventStream(req, res, getSession(cookie(req, SESSION_COOKIE))!);

    if (method === 'POST' && path === '/api/admin/sim') {
      const b = await readJson(req);
      try {
        switch (b.action) {
          case 'start':
          case 'resume':
            runner.start();
            break;
          case 'pause':
            runner.pause();
            break;
          case 'reset':
            runner.reset(b.seed !== undefined ? num(b.seed, 'seed') : undefined);
            break;
          case 'speed':
            runner.setSpeed(num(b.speed, 'speed'));
            break;
          case 'mode':
            runner.setMode(b.mode === 'manual' ? 'manual' : ('simulation' as Mode));
            break;
          default:
            throw new HttpError(400, 'Unknown action');
        }
      } catch (err) {
        if (err instanceof HttpError) throw err;
        throw new HttpError(400, (err as Error).message);
      }
      broadcast(true);
      return send(res, 200, { ok: true });
    }

    if (method === 'PUT' && path === '/api/admin/params') {
      const b = await readJson(req);
      const errors = runner.sim.engine.setParams(b as never); // FR-ADM-02, range check
      if (errors.length) return send(res, 400, { message: errors.join('\n') });
      db.saveParams(runner.sim.engine.effectiveParams);
      broadcast(true);
      return send(res, 200, { ok: true });
    }

    if (method === 'POST' && path === '/api/admin/drivers') {
      const b = await readJson(req);
      const driverId = String(b.driverId ?? '').trim();
      const name = String(b.name ?? '').trim();
      const password = String(b.password ?? '');
      const capacity = b.capacity === undefined ? e.params.defaultCapacity : num(b.capacity, 'capacity');
      if (!/^[A-Za-z0-9_-]{2,20}$/.test(driverId)) throw new HttpError(400, 'Driver ID must be 2-20 letters/digits');
      if (!name || password.length < 6) throw new HttpError(400, 'Name and a password of at least 6 characters are required');
      if (db.getAccount(driverId)) throw new HttpError(409, 'ID already exists');
      try {
        e.addDriver({ driverId, name, capacity }); // FR-DRV-01
      } catch (err) {
        throw new HttpError(400, (err as Error).message);
      }
      db.insertDriver({ driverId, name, capacity, homeHubId: e.hubs[0].hubId, password, shifts: [] });
      broadcast(true);
      return send(res, 201, { ok: true });
    }

    if (method === 'PATCH' && (m = /^\/api\/admin\/drivers\/([A-Za-z0-9_-]+)$/.exec(path))) {
      const b = await readJson(req);
      const active = Boolean(b.active);
      try {
        e.updateDriver(m[1], { active }); // FR-DRV-01 deactivate
      } catch (err) {
        throw new HttpError(404, (err as Error).message);
      }
      db.updateDriverConfig(m[1], { active });
      broadcast(true);
      return send(res, 200, { ok: true });
    }

    if (method === 'GET' && path === '/api/admin/stats.csv') {
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="sdds-stats.csv"' });
      return void res.end('\uFEFF' + statsToCsv(e)); // FR-ADM-04 (BOM so that Excel opens UTF-8 correctly)
    }
  }

  throw new HttpError(404, 'Not found');
}

function formatWave(t: number): string {
  const day = Math.floor(t / 1440) + 1;
  const tod = t % 1440;
  return `D${day} ${String(Math.floor(tod / 60)).padStart(2, '0')}:${String(Math.floor(tod % 60)).padStart(2, '0')}`;
}

// ───────────── Web files (output of npm run build) ─────────────

const WEB_DIR = join(ROOT, 'dist', 'web');
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function serveStatic(res: ServerResponse, path: string): void {
  if (!existsSync(WEB_DIR)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return void res.end('Web client is not built yet. Use `npm run dev` during development or `npm start` for the demo.');
  }
  const file = normalize(join(WEB_DIR, decodeURIComponent(path)));
  const target = file.startsWith(WEB_DIR) && existsSync(file) && statSync(file).isFile() ? file : join(WEB_DIR, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[extname(target)] ?? 'application/octet-stream' });
  res.end(readFileSync(target));
}

const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  try {
    if (path.startsWith('/api/')) await handleApi(req, res, path);
    else serveStatic(res, path);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) send(res, status, { message: (err as Error).message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`SDDS server running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});

// Comment messages to keep SSE connections alive
setInterval(() => {
  for (const c of clients) c.res.write(': ping\n\n');
}, 15000);

export { server, runner, db };
