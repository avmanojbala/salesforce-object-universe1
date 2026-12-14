// Standalone, read-only catalog API + static frontend. Makes no outbound network calls.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { openRepo } from './repo.js';
import { DB_PATH, WEB_DIST } from './paths.js';

export function createApp(repo) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      // connect-src 'self' means the browser itself blocks any call to another host.
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Opener-Policy': 'same-origin',
    });
    next();
  });
  const apiName = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
  const q = (v) => (typeof v === 'string' ? v.trim().slice(0, 100) : '');

  app.get('/api/catalog', (_req, res) => res.json(repo.catalog()));
  app.get('/api/graph', (_req, res) => res.json(repo.graph()));
  app.get('/api/objects', (req, res) => res.json(repo.listObjects({ q: q(req.query.q), cloud: q(req.query.cloud) })));
  app.get('/api/objects/:name', (req, res) => {
    if (!apiName.test(req.params.name)) return res.status(400).json({ error: 'Invalid object name' });
    const version = q(req.query.version);
    if (version && !/^\d+\.\d$/.test(version) && version !== 'unspecified') return res.status(400).json({ error: 'Invalid version' });
    const o = repo.getObject(req.params.name, version);
    return o ? res.json(o) : res.status(404).json({ error: 'Object not in the local catalog' });
  });
  // CSV of one object's fields. Cells starting with = + - @ are prefixed to block spreadsheet formula injection.
  app.get('/api/objects/:name/export.csv', (req, res) => {
    if (!apiName.test(req.params.name)) return res.status(400).json({ error: 'Invalid object name' });
    const version = q(req.query.version);
    if (version && !/^\d+\.\d$/.test(version) && version !== 'unspecified') return res.status(400).json({ error: 'Invalid version' });
    const o = repo.getObject(req.params.name, version);
    if (!o) return res.status(404).json({ error: 'Object not in the local catalog' });
    const cell = (v) => {
      let s = v == null ? 'Not documented' : Array.isArray(v) ? v.join('; ') : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const head = ['apiName', 'label', 'dataType', 'introducedIn', 'versionStatus', 'referenceTo', 'relationshipName', 'description', 'docUrl'];
    const rows = o.fields.map((f) => [f.apiName, f.label, f.dataType, f.introducedIn, f.versionStatus, f.referenceTo, f.relationshipName, f.description, f.provenance?.docUrl].map(cell).join(','));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${o.apiName}-fields.csv"` });
    res.send([head.join(','), ...rows].join('\r\n'));
  });
  app.get('/api/search', (req, res) => {
    const term = q(req.query.q);
    if (!term) return res.json({ objects: [], fields: [] });
    res.json({ objects: repo.listObjects({ q: term }), fields: repo.searchFields(term) });
  });
  app.get('/api/export', (_req, res) => {
    res.set('Content-Disposition', 'attachment; filename="salesforce-object-universe-export.json"');
    res.json(repo.exportAll());
  });

  if (fs.existsSync(WEB_DIST)) {
    app.use(express.static(WEB_DIST));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(WEB_DIST, 'index.html')));
  }
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
  return app;
}

if (import.meta.url === new URL(`file://${process.argv[1]}`).href || process.argv[1]?.endsWith('server.js')) {
  if (!fs.existsSync(DB_PATH)) { console.error(`No catalog database at ${DB_PATH}. Run: npm run db:build`); process.exit(1); }
  const port = Number(process.env.PORT ?? 3001);
  const host = process.env.HOST ?? '127.0.0.1';
  createApp(openRepo()).listen(port, host, () => console.log(`Object Universe API on http://${host}:${port}`));
}
