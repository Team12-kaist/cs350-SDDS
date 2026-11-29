# Setup guide (POR-03)

Goal: install and start SDDS on a new Windows or macOS PC in under 30 minutes.

## 1. Install the tools

1. **Node.js 22.18 or newer** – download the LTS installer from <https://nodejs.org> and keep the default options.
   Check in a terminal: `node -v` should print `v22.18.0` or higher.
2. **Git** – <https://git-scm.com> (Windows: keep the default options).

## 2. Get the code

```bash
git clone https://github.com/Team12-kaist/cs350-SDDS.git
cd cs350-SDDS
npm install
```

## 3. Start

```bash
npm start
```
or 
```bash
npm run dev
```
to see live preview during code edit.

Open <http://localhost:3000> in Chrome or Edge.

- Admin dashboard: log in as `admin` / `admin1234`, press **Start**.
- Driver console: log in as `D01` … `D16` / `driver1234` (use another browser or a private window to be admin and driver at the same time).
- Order page: no login.

The database is created automatically in `data/sdds.db`.

```bash
npm run simulate
```
to run simulation without running server.

## Using other PCs on the same network (optional)

Start the server with `HOST=0.0.0.0` (macOS) or `$env:HOST="0.0.0.0"; npm start` (Windows PowerShell),
then open `http://<IP of the server PC>:3000` on the other PCs.

## Troubleshooting

| Problem | Fix |
|---|---|
| PowerShell: *running scripts is disabled on this system* | Run once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, or use `npm.cmd` instead of `npm`. |
| `node:sqlite` not found / `.ts` file error | Node.js is too old. Install 22.18 or newer. |
| Port 3000 already in use | `PORT=3001 npm start` (PowerShell: `$env:PORT=3001; npm start`). |
| Wrong or broken data | Stop the server, run `npm run reset-db`, start again. |
| Changed `config/default-scenario.json` but nothing changed | Drivers are stored in the database on first start. Run `npm run reset-db`. |
