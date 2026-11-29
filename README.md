# SDDS – Shared Delivery Decision System

We implement the system specified in [`docs/srs/Team6_SRS_1.pdf`](docs/srs/Team6_SRS_1.pdf): a decision engine that groups
last-mile delivery orders into routes, assigns drivers at every wave, and visualizes the result.

- **Language**: TypeScript everywhere (engine, server, web)
- **Server:** Node.js built-ins only – `node:http`, `node:sqlite`, `node:crypto` (no database to install)
- **Web:** React + Vite. Live updates via Server-Sent Events
- **Tests:** Vitest
- Everything runs on **one PC** (localhost). No internet connection or paid service is needed.

## Quick start

Requires **Node.js 22.18 or newer** (the current LTS is fine). See [`docs/SETUP.md`](docs/SETUP.md) for a step-by-step guide.

```bash
npm install
npm start          # builds the web client and starts the server
```

Open <http://localhost:3000>.

| Account | ID | Password |
|---|---|---|
| Administrator | `admin` | `admin1234` |
| Drivers | `D01` … `D16` | `driver1234` |

Customers need no account: use the **Order** and **Order status** pages.

### Development

```bash
npm run dev        # server (auto-restart) + Vite dev server with hot reload → http://localhost:5173
npm test           # unit tests
npm run typecheck  # TypeScript check
npm run reset-db   # delete the local database (data/) – it is re-created on next start
npm run simulate   # simulate the planner without running server
```

### Simulation command

`npm run simulate` runs the default scenario for seven simulated days and prints the share of waves
with carry-over, total and baseline travel distances, distance savings, and order counts.
The command uses the in-memory engine and reads `config/default-scenario.json`.

```bash
npm run simulate
npm run simulate -- --days 1
npm run simulate -- --days 7 --seed 42
```

## Project structure
![repository map](.img/cs350-SDDS-repo-map.png)

```
engine/                 Decision Engine + Virtual Map + simulators. Pure TypeScript, no I/O.
  DecisionEngine.ts     F1 order entry, F2 sub-hub allocation, F3 wave planning, F4 exceptions, F5 drivers
  planning/             Planner interface (MNT-01), GreedyPlanner, route builder, plan validation (REL-01)
  map/                  MapService interface (MNT-02), GridMap
  simulators/           OrderSimulator, DriverSimulator (F6)
  Simulation.ts         simulation clock: engine + simulators
  params.ts             SRS 3.5.3 parameters with allowed ranges
  stats.ts              FR-ADM-03 statistics, CSV export
server/                 Local server: HTTP API, login, SQLite storage, SSE live updates
web/                    React client: Order, Order status, Driver console, Admin dashboard
config/default-scenario.json   Virtual city, driver roster, demand profile (SRS 3.6.3)
tests/                  Vitest tests
docs/                   SRS, setup guide, requirements traceability, decisions, design, meeting notes
```

## Where to start

- [`docs/requirements-trace.md`](docs/requirements-trace.md) – every SRS requirement, its status and code location.
  Use it to create and assign issues.
- [`docs/decisions.md`](docs/decisions.md) – answers from the SRS authors and our own design decisions.
- [`docs/design/architecture.md`](docs/design/architecture.md) – how the parts fit together.

## Team workflow

- Branches: `main` ← pull request ← `feature/<area>-<topic>` (e.g. `feature/engine-regrouping`)
- Do not push to `main` directly. CI (typecheck, tests, build on Windows and Ubuntu) must pass.
- Put the SRS requirement ID in the issue title, e.g. `[FR-PLN-09] Improve route optimization`.
- Write `Closes #<issue>` in the PR description.
