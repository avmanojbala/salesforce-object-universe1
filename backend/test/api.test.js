import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadSeed, buildDatabase } from '../src/import.js';
import { validateSeed } from '../src/validate.js';
import { openRepo } from '../src/repo.js';
import { createApp } from '../src/server.js';

const dbPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sou-')), 't.db');
const seed = loadSeed();
buildDatabase(seed, dbPath);
const repo = openRepo(dbPath);

test('seed validates', () => assert.deepEqual(validateSeed(seed.meta, seed.objects).errors, []));
test('validator rejects fabricated verification', () => {
  const bad = structuredClone(seed.objects[0]);
  bad.data.provenance.verification = 'verified';
  bad.data.provenance.lastVerified = null; // verified without a verification date must be rejected
  assert.ok(validateSeed(seed.meta, [bad]).errors.length > 0);
});
test('validator rejects non-Salesforce doc hosts', () => {
  const bad = structuredClone(seed.objects[0]);
  bad.data.provenance.docUrl = 'https://example.com/x';
  assert.ok(validateSeed(seed.meta, [bad]).errors.length > 0);
});
test('core objects present in the seed', () => {
  const names = new Set(repo.listObjects().map((o) => o.apiName));
  for (const n of ['Account', 'Campaign', 'Case', 'Contact', 'Lead', 'Opportunity', 'User']) assert.ok(names.has(n), n);
});
test('Account children derived from Contact.AccountId', () => {
  const kids = repo.getObject('Account').children;
  assert.ok(kids.some((c) => c.fromObject === 'Contact' && c.fromField === 'AccountId' && c.source === 'derived_from_relationships'));
});
test('out-of-catalog targets flagged', () => {
  const names = new Set(repo.listObjects({}).map((o) => o.apiName));
  let checked = 0;
  for (const n of names) {
    for (const p of repo.getObject(n).parents) {
      assert.equal(p.toInCatalog, names.has(p.toObject), `${n} -> ${p.toObject}`);
      checked++;
    }
  }
  assert.ok(checked > 0);
});
test('search treats LIKE wildcards literally', () => {
  // an unescaped % would match every object; literal % only matches text that contains it
  assert.ok(repo.listObjects({ q: '%' }).length < repo.listObjects({}).length);
  assert.equal(repo.listObjects({ q: 'zzzz%' }).length, 0);
});

test('version status derives only from documented introduction versions', () => {
  const acct = repo.getObject('Account', '60.0').fields;
  const documented = acct.find((f) => f.introducedIn === '61.0');
  assert.equal(documented?.versionStatus, 'not_yet_introduced');
  assert.ok(acct.some((f) => f.introducedIn && f.versionStatus === 'available'));
  assert.ok(acct.filter((f) => !f.introducedIn).every((f) => f.versionStatus === 'not_documented'));
  assert.ok(repo.getObject('Account').fields.every((f) => f.versionStatus === null)); // no version selected: no claim
});

test('CSV export is well-formed, versioned and formula-safe', async () => {
  const server = createApp(repo).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const ok = await fetch(`${base}/api/objects/Account/export.csv?version=60.0`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('content-type'), /text\/csv/);
    const body = await ok.text();
    assert.ok(body.startsWith('apiName,label,dataType'));
    assert.ok(body.includes('"Not yet introduced"') === false); // statuses are machine values, not prose
    assert.ok(body.includes('not_yet_introduced'));
    for (const line of body.split('\r\n').slice(1)) assert.ok(!/^"[=+@-]/.test(line), line);
    assert.equal((await fetch(`${base}/api/objects/Account/export.csv?version=bad`)).status, 400);
    assert.equal((await fetch(`${base}/api/objects/Nope_1/export.csv`)).status, 404);
  } finally { server.close(); }
});
