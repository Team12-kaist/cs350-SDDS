# Decision log

Answers from the SRS authors (Team 6), and our own design decisions.
Code that depends on a decision mentions it in a comment (e.g. "D3").

| # | Topic | Decision | Source | Date |
|---|---|---|---|---|
| D1 | Orders that could be delivered but are deferred | Follow the SRS: every feasible order is assigned; only orders that cannot be served under the constraints are carried over, with priority across all sub-hubs (FR-PLN-10, FR-EXC-01). | SRS / meeting | 2026-11-12 |
| D2 | Driver location at shift start | Our choice: each driver starts at a sub-hub given in `config/default-scenario.json` (`startHubId`). After a route the driver stays at the last stop; at the next wave they travel (deadhead) from there to the assigned sub-hub, as the SRS defines. | Meeting + SRS 1.1 | 2026-11-12 |
| D3 | State changes during planning | Plan on the state at the wave start time. Planning runs synchronously, so nothing changes while it runs. | Meeting | 2026-11-12 |
| D4 | Cancellations during planning | Assume no cancellations while planning (10 s). Because planning is synchronous, cancellation requests that arrive during it are processed afterwards in arrival order (REL-05). | Meeting | 2026-11-12 |
| D5 | Order locations | Every location is snapped to the nearest road intersection (grid point), so road distance = Manhattan distance. | Team | 2026-11-15 |
| D6 | Virtual map | Grid map 12 km × 12 km, roads every 500 m (FR-MAP-01). Real map data is allowed but not used. | Meeting + SRS | 2026-11-12 |
| D7 | Traffic | Not modeled. Travel time = distance ÷ average speed (A-11). | Meeting + SRS | 2026-11-12 |
| D8 | Technology | TypeScript; Node.js built-ins for the server (`node:http`, `node:sqlite`, `node:crypto` scrypt); React + Vite; Server-Sent Events for live updates. No native modules, so `npm install` works the same on Windows and macOS. | Team | 2026-11-15 |
| D9 | Simulation calendar | A run starts on Monday 00:00 (KST). Day of week index 0 = Monday. | Team | 2026-11-15 |
| D10 | Order numbers | 8 random characters from the seeded random generator, so runs stay reproducible (REL-03) while numbers are not sequential (SEC-04). | Team | 2026-11-15 |
| D11 | UI language | English. | Team | 2026-11-15 |

## Open issues

- **OI-01 (SRS):** the regrouping threshold (50%) is tentative.
- **PR-07:** with the default scenario our first planner carries over orders in about 57%, current planner carries over about 51.5% (target ≤ 10%). Instead distance reduction rate has decreased (63% -> 58%). Main cause: peak orders (12:00–20:00) reach the sub-hubs 3 hours later (15:00–23:00), when only 6 and then 4 drivers are on shift. The SRS says the default values are "to be calibrated in testing" – decide with the TA whether to change shifts/demand or improve the planner.
- **FR-EXC-08:** the "returned at most once" rule is recorded (`regroupedOnce`) but not yet enforced when the order is later assigned to a normal route.
