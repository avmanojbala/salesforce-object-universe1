# Documentation ingestion (Phase 2)

Reads **public** Salesforce documentation pages and writes seed JSON. It never contacts a Salesforce org and has no
credentials, tokens or login of any kind (enforced by `npm run check:offline`, which also scans `ingest/`).

```bash
npm run ingest:list                      # object pages found on the public index
npm run ingest                           # the objects listed in data/curation/curation.json
node ingest/src/cli.js run --objects Account,Contact
node ingest/src/cli.js run --all --limit 25 --delay-ms 1500   # larger runs; be polite
node ingest/src/cli.js run --offline     # re-run purely from the local cache
npm run db:build                         # rebuild SQLite from the seed
```

## Pipeline
1. **Fetch** (`fetcher.js`): https only, host/path allow-list (`developer.salesforce.com/docs/`), every redirect hop re-checked,
   `robots.txt` honoured, identifying User-Agent, 1 request/second default, 30 s timeout, 6 MB cap, no cookies or credentials.
   Raw HTML is cached in `data/ingest-cache/` (git-ignored, untrusted data, never executed).
2. **Parse** (`parse.js`): pure functions over the server-rendered HTML. Only text present on the page is extracted. Anything absent stays `null`.
3. **Merge** (`merge.js`): parsed data plus the curation overlay (`data/curation/curation.json`) become seed objects.
4. **Validate**: the same zod/consistency rules as the importer. An object that fails is not written.
5. **Track**: `data/seed/ingest-manifest.json` records URL, SHA-256, fetch time and parser version per object.

## Provenance rules
| Data | Source | Verification |
|---|---|---|
| Description, fields, types, properties, relationships, intro versions, supported calls, associated objects | `officially_documented` (read from the page) | `verified`, `lastVerified` = fetch date |
| Labels, cloud classification | curation overlay (`curated_classification`), not on the reference pages | unverified |
| Child relationship names | not published on object pages | `null` (Not documented) |
| Per-version availability | derived from documented "Introduced: API version X" only | fields without it are `not_documented` |

Re-running on the same cache is idempotent (byte-identical output). `--refresh` re-downloads.
Duplicates (two URLs resolving to one object) are skipped and reported.
