# Salesforce Object Universe

A **standalone, offline** explorer for Salesforce standard-object documentation: a 3D globe of objects, searchable metadata, fields, relationships, per-API-version availability, CSV/JSON export, and links to the official docs.

> **No Salesforce org connectivity — now or in any planned phase.** No login, OAuth, JWT, Connected Apps, tokens, REST/Metadata API calls, or CLI auth. You never enter a Salesforce username or password. All data is read from a local SQLite file built from JSON files in `data/seed/`. `npm run check:offline` fails if such code appears, and the server's CSP (`connect-src 'self'`) stops the browser calling any other host.

The bundled catalog covers **1,842 standard objects and 22,362 fields**, taken from the public Salesforce Object Reference. Where the docs don't say something (for example when a field was introduced), the app shows "Not documented" instead of guessing.

---

## Quick start (any Mac, Linux or Windows machine)

### 1. Install Node.js
You need **Node.js 22.13 or newer** (Node 22 LTS, 24 or 25 all work). Check what you have:

```bash
node -v
```

If it is missing or older than v22.13, install it from <https://nodejs.org> (choose the LTS). If you use nvm: `nvm install 22 && nvm use` (the repo has an `.nvmrc`).

### 2. Get the code and install dependencies
```bash
git clone https://github.com/avmanojbala/salesforce-object-universe1.git
cd salesforce-object-universe1
npm install
```

### 3. Run it on localhost
```bash
npm run dev:api
```

Then open **<http://127.0.0.1:3001>** in your browser.

The first run takes about a minute because `dev:api` prepares everything for you:

| Step | What happens |
|------|--------------|
| Checks Node | Stops with a clear message if Node is older than 22.13 |
| Builds the database | Creates `data/catalog.db` from `data/seed/` (skipped when it is already up to date) |
| Builds the web app | Creates `frontend/dist/` (skipped when it already exists) |
| Starts the server | Serves the API **and** the web app on port 3001, and restarts when backend code changes |

Press **Ctrl+C** to stop. Later runs start in a few seconds.

---

## Configuration (optional)

| Variable | Default | Meaning |
|----------|---------|---------|
| `PORT` | `3001` | Port to listen on |
| `HOST` | `127.0.0.1` | Interface to bind. Keep the default to stay local to your machine. Use `0.0.0.0` only if you deliberately want other devices on your network to reach it |
| `SOU_DB_PATH` | `data/catalog.db` | Location of the SQLite database |

```bash
PORT=4000 npm run dev:api            # macOS / Linux
$env:PORT=4000; npm run dev:api      # Windows PowerShell
```

## Other ways to run

| Command | Use |
|---------|-----|
| `npm start` | Rebuilds the web app and database, then serves once (no auto-restart) |
| `npm run dev:web` | Vite dev server with hot reload on <http://localhost:5173> (proxies `/api` to 3001, so run `npm run dev:api` too) |
| `docker compose up --build` | Container on <http://127.0.0.1:3001> |
| `npm test` | Backend tests, ingestion parser tests, and the offline guard |
| `npm run validate` | Validates the seed data without building anything |

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `Node.js … is too old` | Install Node 22.13+ (see step 1), open a new terminal, run `node -v` to confirm |
| `Dependencies are not installed` | Run `npm install` in the project folder |
| `npm install` fails with `EACCES` on `~/.npm` | Your npm cache is owned by root. Run `sudo chown -R $(id -u):$(id -g) ~/.npm`, or use `npm install --cache ./.npm-cache` |
| Errors about `@rollup/rollup-*` or `esbuild` platform binaries | The `node_modules` came from another OS. Delete it and reinstall: `rm -rf node_modules frontend/node_modules backend/node_modules && npm install` |
| `Port 3001 is already in use` (`EADDRINUSE`) | Another process uses it. Use `PORT=3002 npm run dev:api`, or stop the other process |
| Blank page or `Cannot GET /` | The web build is missing. Delete `frontend/dist` and run `npm run dev:api` again |
| Data looks old after editing `data/seed` | `npm run dev:api` rebuilds the database when the seed is newer. To force it: `npm run db:build` |
| Build error about `node:sqlite` | Node is too old. Upgrade to 22.13+ |

## How it works

```
data/seed/*.json  ──(npm run db:build)──►  data/catalog.db  ──►  Express API (read-only)  ──►  React + three.js globe
 curated overlay: data/curation/curation.json                       serves frontend/dist
```

- `data/seed` seed JSON (one file per object) · `data/curation` labels and cloud classification
- `backend/src` schema, validator, importer, read-only parameterized API
- `frontend/src` React + three.js UI
- `ingest/` optional tool that refreshes the seed from the public Object Reference (see below)
- `docs/` architecture, ingestion and security notes

`data/catalog.db`, `frontend/dist/` and `node_modules/` are generated, so they are not in git.

## What the data is (and isn't)
- Every entry carries provenance: source type, documentation URL, last-verified date, API version, availability and verification status.
- API versions, per-version availability and anything not in the docs are shown as "Not documented", never inferred.
- Entries are marked `unverified` unless they have a recorded verification date.
- The version dropdown drives `?version=`. A field's availability is derived only from its documented "Introduced" version.
- Not covered: custom objects, managed-package objects, org-specific configuration.

## Features
- 3D globe with search, cloud filter (including "Not classified"), hover and select (the cloud filter also opens the 2D cloud view below)
- **2D cloud view:** click a cloud chip (for example *Sales Cloud*) at the top left to replace the globe with a 2D relationship diagram.
  - Large dots are the objects classified in that cloud. Smaller muted dots on the outer ring are related objects from other clouds or not classified.
  - Arrows point from the object that holds the lookup/master-detail field to the object it references. Hover an object to highlight its links.
  - Scroll to zoom, drag to pan, and use *Reset* or *Back to globe* (or *All clouds*) to return.
  - Only the 40 most-connected related objects are drawn; the legend says how many were left out.
  - Click any object to open the same detail panel as on the globe.
  - *Not classified* (about 1,800 objects) still filters the globe only, because that many objects would not be readable as a diagram.
  - Cloud membership comes only from the curation file `data/curation/curation.json`; objects without an entry are shown as not classified, never guessed.
- Object detail panel: fields, relationships (parents/children), provenance
- **Export:** *Export JSON* (whole catalog) in the header, *Fields CSV* per object (formula-injection safe)
- Read-only API: `/api/catalog`, `/api/objects/:name?version=60.0`, `/api/objects/:name/export.csv?version=60.0`

## Refreshing the data (optional, developers only)

Reads only public pages under `developer.salesforce.com/docs/`: https only, host allowlist, robots.txt respected, rate-limited, no cookies or credentials. No org is involved.

```bash
npm run ingest:list      # discover object pages
npm run ingest           # ingest, validate, write data/seed
npm run db:build         # rebuild the SQLite database
```

Details and safety controls: [docs/INGESTION.md](docs/INGESTION.md).

## Security and hosting
- The server is read-only and has no login, because the data is public documentation metadata. Do not expose it to the internet without deciding that is acceptable. See [docs/SECURITY.md](docs/SECURITY.md).
- Audit dependencies with `npm run security:audit`.
- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
