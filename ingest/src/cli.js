// Documentation ingestion CLI. Public docs in, validated seed JSON out. No org access of any kind.
//   node src/cli.js run [--objects Account,Contact] [--limit N] [--delay-ms 1000] [--refresh] [--offline]
//   node src/cli.js list            list object pages found on the public index
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Fetcher } from './fetcher.js';
import { parseIndex, parseObjectPage } from './parse.js';
import { buildObjectSeed, documentedVersions, canonicalObjectUrl, PARSER_VERSION } from './merge.js';
import { validateSeed } from '../../backend/src/validate.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SEED = process.env.SOU_SEED_DIR ?? path.join(ROOT, 'data/seed');
const CURATION = path.join(ROOT, 'data/curation/curation.json');
const CACHE = process.env.SOU_INGEST_CACHE ?? path.join(ROOT, 'data/ingest-cache');
const INDEX_URL = 'https://developer.salesforce.com/docs/platform/object-reference/references/standard-objects';

function args(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) { a._.push(argv[i]); continue; }
    const k = argv[i].slice(2);
    a[k] = ['refresh', 'offline'].includes(k) ? true : argv[++i];
  }
  return a;
}
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const writeJson = (f, d) => fs.writeFileSync(f, JSON.stringify(d, null, 2) + '\n');
const log = (...m) => console.log(...m);

async function main() {
  const a = args(process.argv.slice(2));
  const cmd = a._[0] ?? 'run';
  const fetcher = new Fetcher({ cacheDir: CACHE, delayMs: Number(a['delay-ms'] ?? 1000), offline: !!a.offline, refresh: !!a.refresh, log });
  const index = parseIndex((await fetcher.get(INDEX_URL)).html);
  if (!index.length) throw new Error('Index page yielded no object links; the page layout may have changed. Aborting.');
  if (cmd === 'list') { index.forEach((i) => log(i.url)); log(`${index.length} object pages`); return; }
  if (cmd !== 'run') throw new Error(`Unknown command '${cmd}'`);

  const curation = fs.existsSync(CURATION) ? readJson(CURATION) : { objects: {} };
  const bySlug = new Map(index.map((i) => [i.url.match(/object-([^/]+)\.html$/)[1], i.url]));
  let targets;
  if (a.objects) {
    targets = a.objects.split(',').map((n) => n.trim()).filter(Boolean).map((n) => {
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(n)) throw new Error(`Invalid object name '${n}'`);
      const url = bySlug.get(n.toLowerCase().replace(/_/g, '-')) ?? bySlug.get(n.toLowerCase());
      if (!url) throw new Error(`'${n}' is not listed on the public Standard Object Reference index`);
      return url;
    });
  } else {
    targets = (a.all ? index.map((i) => i.url) : Object.keys(curation.objects).map((n) => bySlug.get(n.toLowerCase()) ?? canonicalObjectUrl(n)));
  }
  targets = [...new Set(targets)];
  if (a.limit) targets = targets.slice(0, Number(a.limit));

  fs.mkdirSync(path.join(SEED, 'objects'), { recursive: true });
  const manifest = fs.existsSync(path.join(SEED, 'ingest-manifest.json')) ? readJson(path.join(SEED, 'ingest-manifest.json')) : { sources: {} };
  const written = new Map(); // apiName -> url, for deduplication
  const warnings = []; const failures = [];

  for (const url of targets) {
    try {
      const page = await fetcher.get(url);
      const parsed = parseObjectPage(page.html);
      if (written.has(parsed.apiName)) { warnings.push(`duplicate: ${url} resolves to ${parsed.apiName} already ingested from ${written.get(parsed.apiName)}; skipped`); continue; }
      if (!parsed.fields.length) throw new Error('page parsed to zero fields; layout may have changed');
      const date = page.fetchedAt.slice(0, 10);
      const { object, warnings: w } = buildObjectSeed(parsed, { url: page.finalUrl.split('#')[0], date, curation: curation.objects[parsed.apiName] });
      warnings.push(...w);
      const single = validateSeed({ ...readJson(path.join(SEED, 'meta.json')) }, [{ file: `${object.apiName}.json`, data: object }]);
      const relevant = single.errors.filter((e) => !e.startsWith('meta.json'));
      if (relevant.length) throw new Error('failed validation:\n    ' + relevant.slice(0, 8).join('\n    '));
      written.set(parsed.apiName, url);
      writeJson(path.join(SEED, 'objects', `${object.apiName}.json`), object);
      manifest.sources[object.apiName] = { url: page.finalUrl, sha256: page.sha256, fetchedAt: page.fetchedAt, parserVersion: PARSER_VERSION };
      log(`${page.fromCache ? 'cache' : 'fetch'}  ${object.apiName}: ${object.fields.length} fields, ${object.fields.filter((f) => f.introducedIn).length} with documented intro version`);
    } catch (e) {
      failures.push(`${url}: ${e.message}`);
      log(`FAIL   ${url}: ${e.message.split('\n')[0]}`);
    }
  }

  // Refresh the API-version catalog from every seed object (documented versions only).
  const meta = readJson(path.join(SEED, 'meta.json'));
  const all = fs.readdirSync(path.join(SEED, 'objects')).filter((f) => f.endsWith('.json')).map((f) => readJson(path.join(SEED, 'objects', f)));
  const versions = documentedVersions(all);
  meta.apiVersions = [
    meta.apiVersions.find((v) => v.version === 'unspecified') ?? { version: 'unspecified', label: 'Documentation snapshot (API version not recorded)', status: 'not_documented', notes: null },
    ...versions.map((v) => ({ version: v, label: `API version ${v}`, status: 'documented', notes: 'Appears in the documentation as an introduction version. Not a statement about which versions Salesforce currently supports.' })),
  ];
  meta.seedRevision = `phase2-${new Date().toISOString().slice(0, 10)}`;
  writeJson(path.join(SEED, 'meta.json'), meta);
  writeJson(path.join(SEED, 'ingest-manifest.json'), { note: 'Source tracking for ingested pages. Regenerated by `npm run ingest`.', sources: Object.fromEntries(Object.entries(manifest.sources).sort()) });

  const final = validateSeed(meta, all.map((d) => ({ file: `${d.apiName}.json`, data: d })));
  log(`\nIngested ${written.size}/${targets.length} pages; ${warnings.length} warnings; ${failures.length} failures.`);
  warnings.slice(0, 40).forEach((w) => log('  warn: ' + w));
  if (warnings.length > 40) log(`  … ${warnings.length - 40} more warnings`);
  if (final.errors.length) { log('Seed validation FAILED:'); final.errors.slice(0, 20).forEach((e) => log('  - ' + e)); process.exit(1); }
  if (failures.length) process.exit(2);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
