# Security notes

- **No org connectivity, ever.** No login, OAuth, JWT, Connected App, token, CLI auth or customer-org API. `npm run check:offline` scans source and manifests for such patterns on every `npm test`.
- **Runtime is offline and read-only.** The API only reads the local SQLite file, binds to 127.0.0.1 by default (Docker publishes loopback only), uses parameterised SQL, validates names and versions, and sends a strict CSP (`connect-src 'self'`).
- **CSV export** neutralises spreadsheet formula injection (cells starting with `= + - @` are prefixed).
- **Ingestion** is the only code that touches the network: https, `developer.salesforce.com/docs/` only, redirects re-checked, robots.txt honoured, rate-limited, size/time capped, no cookies or credentials. Fetched HTML is treated as untrusted text: parsed, never executed or rendered.
- **Dependencies:** `npm run security:audit` (needs network). Last run: 0 known vulnerabilities (zod upgraded to 4.x for GHSA-mrhx-c7xc-m3w5).
- **Container:** non-root user, read-only filesystem, all capabilities dropped, no-new-privileges, healthcheck.
- **Local file hygiene:** `data/ingest-cache/` and `data/catalog.db` are git-ignored build artefacts.
