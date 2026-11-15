# Architecture

```mermaid
flowchart LR
  subgraph PC["Demo PC (localhost)"]
    subgraph Server["Node.js server (server/)"]
      API["HTTP API + login"] --> Engine
      SSE["SSE live updates"]
      Runner["SimRunner (clock: start/pause/speed)"] --> Sim
      subgraph Sim["Simulation (engine/)"]
        Engine["DecisionEngine"] --> Planner["Planner (GreedyPlanner)"]
        Engine --> Map["MapService (GridMap)"]
        OS["OrderSimulator"] --> Engine
        DS["DriverSimulator"] --> Engine
      end
      Engine -- events --> DB[("SQLite data/sdds.db")]
      Runner --> SSE
    end
    Browser["Browser (web/)\nOrder · Status · Driver console · Admin dashboard"]
    Browser -- "HTTP (fetch)" --> API
    SSE -- "EventSource" --> Browser
  end
```

## Rules

- `engine/` has no I/O and does not import from `server/` or `web/`. It can be tested on its own (MNT-01).
- The planner only sees a `PlanningInput` snapshot and returns routes. New algorithms implement `Planner` and are
  registered in `engine/planning/index.ts`.
- All distance/time/path questions go through `MapService` (MNT-02).
- Random numbers come only from `engine/random.ts` (seeded, REL-03). Never use `Math.random()` in the engine.
- Parameters live in the database (`parameter` table) and are edited on the Admin dashboard; changes apply from the next wave.

## One simulation step (`Simulation.advance`)

1. DriverSimulator moves drivers (heading to sub-hub → loading → delivering → idle).
2. Clock advances (max. 1 simulated minute per step, and it stops exactly at wave times).
3. OrderSimulator creates orders (hourly demand profile) and scheduled cancellations.
4. Middle-mile arrivals: `In transit` → `At sub-hub`.
5. Driver duty status (Idle / Off duty) and utilization.
6. At a wave time: collect eligible orders and available drivers → plan → validate (REL-01) → publish → carry over the rest.

## Concurrency (REL-05)

Node.js handles one request at a time and every engine method is synchronous. Wave planning, regrouping and
cancellations therefore never overlap; requests that arrive meanwhile wait and are processed in arrival order.
If a future planner becomes slow (close to the 10 s limit), move it to a `worker_thread` so that order entry stays
responsive (AVL-03).

## Data stored (SRS 3.3)

Tables: `subhub`, `driver`, `shift`, `orders`, `wave`, `route`, `stop`, `parameter`, `account`, `event_log`.
Accounts, drivers, shifts and parameters survive a run reset; run data (orders, waves, routes, stops, event log) is
cleared on reset. Passwords are stored as salted scrypt hashes.

## API overview

| Method | Path | Who |
|---|---|---|
| GET | `/api/public/map` | anyone |
| POST | `/api/public/orders/preview` · `/api/public/orders` | customer |
| GET / POST | `/api/public/orders/:no` · `/:no/cancel` | customer |
| POST | `/api/auth/login` · `/api/auth/logout` · GET `/api/auth/me` | all |
| GET | `/api/driver/events` (SSE) · PUT `/api/driver/settings` | driver |
| GET | `/api/admin/events` (SSE) | admin |
| POST | `/api/admin/sim` (`start` `pause` `resume` `reset` `speed` `mode`) | admin |
| PUT | `/api/admin/params` | admin |
| POST / PATCH | `/api/admin/drivers` · `/api/admin/drivers/:id` | admin |
| POST | `/api/admin/orders` | admin |
| GET | `/api/admin/stats.csv` | admin |
