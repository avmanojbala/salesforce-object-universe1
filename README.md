# Salesforce Object Universe

A **standalone, offline** explorer for Salesforce standard-object documentation: a 3D globe of objects, searchable metadata, fields, relationships, and links to official docs.

**There is no Salesforce org connectivity — now or in any planned phase.** No login, OAuth, JWT, Connected Apps, tokens, REST/Metadata API calls, or CLI auth. All data is read from a local SQLite file built from JSON seed files in `data/seed/`. `npm run check:offline` fails the build if such code or dependencies appear, and the server's CSP (`connect-src 'self'`) stops the browser calling any other host.

## Run
Requires Node ≥ 22.13.
```bash
npm install
npm start          # builds the web app + database, serves on http://127.0.0.1:3001
```
Dev mode: `npm run db:build`, then `npm run dev:api` and `npm run dev:web` (http://localhost:5173).
Docker: `docker compose up --build` → http://127.0.0.1:3001.

## What the data is (and isn't)
- Phase 1 seed: Account, Contact, Lead, Opportunity, Case, User, Campaign (a **partial** field set per object, not every field).
- Every entry carries provenance: source type, documentation URL, last-verified date, API version, availability, verification status.
- Seed content was authored from the public Object Reference **without being machine-checked against the live pages**, so everything is marked `unverified` with no `lastVerified` date. API versions, per-version availability, and anything not documented are shown as "Not documented", never guessed.
- Not covered: custom objects, managed-package objects, org-specific configuration.

## Layout
`data/seed` seed JSON · `backend/src` schema, validator, importer, read-only API · `frontend/src` React + three.js · `docs/ARCHITECTURE.md`.

## Phase 2: documentation ingestion

Refresh the seed from the public Salesforce object reference (no org, login or token involved):

```bash
npm run ingest:list      # discover object pages
npm run ingest           # ingest the curated objects, validate, write data/seed
npm run db:build         # rebuild the SQLite database
```

Labels and cloud classification come from `data/curation/curation.json` (curated, not documented). Everything else
is parsed from the docs with provenance. Details and safety controls: [docs/INGESTION.md](docs/INGESTION.md).
`GET /api/objects/:name?version=60.0` derives per-field availability from documented "Introduced" versions only.

## Phase 3: version filter, export, packaging, hardening

- The **API version** dropdown now drives `?version=`; the Fields tab shows each field's availability in that version (derived only from documented "Introduced" values).
- **Export:** *Export JSON* (whole catalog) in the header, *Fields CSV* per object in the detail panel.
- **Cloud filter** includes a "Not classified" bucket, since only curated objects carry a cloud.
- **Install:** `docker compose up --build` (loopback port 3001) or `npm install && npm run db:build && npm run build:web && npm start`.
- Security notes: [docs/SECURITY.md](docs/SECURITY.md). Audit with `npm run security:audit`.
