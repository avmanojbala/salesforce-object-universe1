# Architecture (Phase 1)

```
data/seed/*.json ──validate (zod)──▶ import.js ──▶ data/catalog.db (SQLite)
                                                        │ read-only
                                              backend/src/repo.js ─▶ Express /api/* ─▶ React + three.js globe
```
- **Seed**: `meta.json` (clouds, API versions, doc index, scope statement) + one file per object. Provenance lives on each object, field overrides optional.
- **Validation** rejects: non-Salesforce doc hosts, `verified` without a date, `officially_documented` without a URL, reference fields without targets, duplicates, unknown clouds.
- **Import** is repeatable and atomic (builds a temp DB, then renames).
- **Schema** uses portable SQL (TEXT/INTEGER, JSON as TEXT) for a later PostgreSQL move; `repo.js` is the only data-access module.
- **Relationships**: stored once as documented reference fields; the child view is derived by reversal and labelled `derived_from_relationships`.
- **API** is read-only, parameterized, input-length limited, with CSP/nosniff headers; binds to 127.0.0.1 by default.
- **Version catalog**: tables exist (`api_versions`, `*_version_availability`); Phase 1 holds one "API version not recorded" entry and no per-version rows.
- **Ingestion engine** (`ingest/`, Phase 2): separate module that reads the public Standard Object Reference and emits the same seed JSON, validated by the same `validateSeed` before the SQLite import. See `docs/INGESTION.md`.
