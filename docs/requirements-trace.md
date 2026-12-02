# Requirements traceability

Status of the starter code against `srs/Team6_SRS_1.pdf`.
✅ implemented (basic) · 🟡 partial / needs improvement · ⬜ not started · 🧪 needs verification (test or demo)

Use this table to create GitHub issues. When you finish one, update its row in the same PR.

## Functional requirements

| ID | Summary | Status | Where | Notes |
|---|---|---|---|---|
| FR-ORD-01 | Accept order from page / simulator / admin | ✅ | `DecisionEngine.submitOrder` | |
| FR-ORD-02 | Reject outside every zone | ✅ | `previewOrder` | |
| FR-ORD-03 | Unique random order number | ✅ | `random.ts orderNo` | D10 |
| FR-ORD-04 | Delay notice before submission | ✅ | `isWaveShort`, OrderPage | |
| FR-ORD-05 | Status lookup | ✅ | `/api/public/orders/:no`, StatusPage | |
| FR-ORD-06 | Cancel until departure | ✅ | `cancelOrder` | |
| FR-HUB-01 | Allocate to covering sub-hub | ✅ | `previewOrder` | |
| FR-HUB-02 | Nearest candidate, avoid shortage | ✅ | `previewOrder` | 🧪 add test with overlapping zones |
| FR-HUB-03 | Arrival = order time + lead time | ✅ | `submitOrder` | |
| FR-HUB-04 | At sub-hub when arrived | ✅ | `processArrivals` | |
| FR-HUB-05 | System-level shortage estimate | ✅ | `isWaveShort` | 🧪 |
| FR-PLN-01 | Wave every interval, aligned to the hour | ✅ | `Simulation.advance`, `nextWaveAtOrAfter` | |
| FR-PLN-02 | Include carried-over orders | ✅ | `runWave` | |
| FR-PLN-03 | Available driver definition | ✅ | `availableDrivers` | |
| FR-PLN-04 | One sub-hub per route, capacity | ✅ | `GreedyPlanner`, `validatePlan` | |
| FR-PLN-05 | Shift end / overrun allowance | ✅ | `routeViolations` | |
| FR-PLN-06 | Maximum route duration | ✅ | `routeViolations` | |
| FR-PLN-07 | Stop sequence and ETAs | ✅ | `sequenceStops` (nearest neighbor + 2-opt) | |
| FR-PLN-08 | Departure time | ✅ | `buildRoute` | |
| FR-PLN-09 | Minimize total distance | 🟡 | `GreedyPlanner` | Greedy heuristic. Main area for improvement (better clustering, driver choice, insertion). |
| FR-PLN-10 | Priority across all sub-hubs | 🟡 | `GreedyPlanner` | The initial greedy pass selects orders by global priority, using distance to break ties. Clustering and stop transfers preserve the selected orders while improving driver availability at the next wave. |
| FR-PLN-11 | One-order routes allowed | ✅ | `GreedyPlanner` | |
| FR-PLN-12 | Publish routes, status Assigned | ✅ | `publishRoute` | |
| FR-EXC-01 | Carry over with count + delayed flag | ✅ | `runWave` | |
| FR-EXC-02 | Cancel unassigned order | ✅ | `cancelOrder` | |
| FR-EXC-03 | Reject cancel after departure | ✅ | `cancelOrder` | |
| FR-EXC-04 | Regroup below threshold before lock time | 🟡 | `regroup` | Basic version; needs tests. |
| FR-EXC-05 | Never change departed routes | ✅ | `regroup` filter | |
| FR-EXC-06 | After lock time: remove stop only | ✅ | `resequence` | |
| FR-EXC-07 | Atomic, time limit | 🟡 | `regroup` | Synchronous (atomic). Time limit checked after the fact. |
| FR-EXC-08 | Returned at most once; regrouped routes not dissolved again | 🟡 | `regroup` | Second part done; first part recorded but not enforced. |
| FR-EXC-09 | Stalled flag, alert, assign first | ✅ | `runWave`, sort order | |
| FR-DRV-01 | Admin adds / deactivates drivers | ✅ | Admin dashboard | New drivers have no shifts until they register them. |
| FR-DRV-02 | Shifts per weekday, crossing midnight | ✅ | Driver console, `time.ts` | |
| FR-DRV-03 | Capacity 1–30 | ✅ | `updateDriver` | |
| FR-DRV-04 | Changes from next wave | ✅ | engine reads values at planning time | |
| FR-DRV-05 | Current / upcoming route, history | 🟡 | Driver console | A driver has at most one route; "upcoming" = assigned but not departed. |
| FR-SIM-01 | Start, pause, resume, reset, speed | ✅ | `SimRunner`, Admin dashboard | 1×–600× |
| FR-SIM-02 | Hourly demand profile | ✅ | `OrderSimulator` | |
| FR-SIM-03 | Out-of-zone and cancellation shares | ✅ | `OrderSimulator` | |
| FR-SIM-04 | Move drivers along roads | ✅ | `DriverSimulator` | |
| FR-SIM-05 | Delivered after service time; Idle after last stop | ✅ | `DriverSimulator` | |
| FR-SIM-06 | Configurable seed | ✅ | Admin dashboard (applied on reset) | |
| FR-ADM-01 | Manual order on the map | ✅ | Admin dashboard | |
| FR-ADM-02 | View / edit parameters | ✅ | Admin dashboard | Range checked |
| FR-ADM-03 | Statistics | ✅ | `stats.ts` | |
| FR-ADM-04 | CSV export | ✅ | `/api/admin/stats.csv` | |
| FR-MAP-01..03 | Grid map, distance/time, path | ✅ | `GridMap` | |

## External interface requirements

| ID | Status | Notes |
|---|---|---|
| EIR-01 – 04 Order page | ✅ | Map click or virtual-address list |
| EIR-05 – 07 Status page | ✅ | Refreshes every 2 s |
| EIR-08 – 13 Driver console | ✅ | EIR-11 notification is an in-page banner |
| EIR-14 – 19 Admin dashboard | ✅ / 🟡 | EIR-17: per-wave table is basic |
| EIR-20 1366×768 | 🧪 | Check layout on a small screen |

## Non-functional requirements

| ID | Status | Notes |
|---|---|---|
| PR-01 allocation < 1 s | ✅ 🧪 | |
| PR-02 planning within limit (300 orders, 30 drivers) | ✅ 🧪 | Current waves plan in a few ms; add a stress test |
| PR-03 regrouping within limit | 🧪 | |
| PR-04 UI reflects change < 2 s | ✅ | SSE every 0.5 s |
| PR-05 speed up to 60× | ✅ | Up to 600× |
| PR-06 15 concurrent sessions | 🧪 | |
| PR-07 carry-over in ≤ 10% of waves | 🟡 | Currently ~51.5% in the default scenario. See decisions.md "Open issues". |
| PR-08 ≥ 30% less distance than baseline | ✅ | ~58% in the default scenario (tested) |
| REL-01 validate before publishing | ✅ | `validatePlan` |
| REL-02 no lost orders | ✅ 🧪 | |
| REL-03 reproducible | ✅ | tested |
| REL-04 progress | ✅ 🧪 | |
| REL-05 no concurrent planning/regrouping/cancel | ✅ | single-threaded, synchronous engine |
| AVL-01 7 days at 60× | 🧪 | Engine alone simulates 7 days in < 1 s |
| AVL-02 fallback plan | ✅ | `createFallbackPlanner` |
| AVL-03 order entry during planning | ✅ | planning takes ms; see architecture.md |
| SEC-01 – 05 | ✅ | sessions, role checks, scrypt hashes |
| MNT-01 – 03 | ✅ | `Planner`, `MapService`, parameters + scenario JSON |
| MNT-04 wave log | 🟡 | wave summary stored; full inputs/outputs not yet |
| POR-01 Windows / macOS | 🟡 | CI runs on Windows + Ubuntu |
| POR-02 Chrome / Edge | 🧪 | |
| POR-03 setup < 30 min | ✅ | `docs/SETUP.md` |
