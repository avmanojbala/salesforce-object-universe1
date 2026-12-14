import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseObjectPage, parseIndex } from '../src/parse.js';
import { buildObjectSeed, documentedVersions } from '../src/merge.js';
import { assertAllowedUrl, parseRobots } from '../src/fetcher.js';
import { validateSeed } from '../../backend/src/validate.js';

const html = fs.readFileSync(new URL('./fixtures/object-sample.html', import.meta.url), 'utf8');
const p = parseObjectPage(html);
const meta = { schemaVersion: 1, seedRevision: 't', name: 't', scopeStatement: 't', apiVersions: [{ version: 'unspecified', label: 'x', status: 'not_documented', notes: null }],
  clouds: [{ id: 'sales', name: 'S', color: '#000000', description: null }], documentationReferences: [] };
const URL1 = 'https://developer.salesforce.com/docs/platform/object-reference/references/standard-objects/object-sample.html';

test('parses header, description, calls', () => {
  assert.equal(p.apiName, 'Sample__Thing');
  assert.equal(p.description, 'Represents a & sample thing.');
  assert.deepEqual(p.supportedCalls, ['create', 'query']);
});

test('parses both li layouts and documented intro version', () => {
  const [score, owner, stage] = p.fields;
  assert.deepEqual(score, { apiName: 'Score', type: 'double', properties: ['Create', 'Filter', 'Nillable'], introduced: '61.0', description: 'A score.' });
  assert.equal(owner.type, 'reference');
  assert.equal(owner.relationshipType, 'polymorphic');
  assert.deepEqual(owner.refersTo, ['User', 'Queue']);
  assert.equal(owner.introduced, undefined); // never invented
  assert.equal(owner.description, 'Owner.\nPolymorphic.');
  assert.deepEqual(stage.possibleValues, ['Open', 'Closed']);
});

test('associated objects keep introduced versions only when stated', () => {
  assert.deepEqual(p.associated, [{ name: 'SampleFeed', introduced: '18.0' }, { name: 'SampleHistory', introduced: null }]);
});

test('unparseable page fails loudly', () => assert.throws(() => parseObjectPage('<html>no heading</html>')));

test('index links are extracted from escaped JSON and deduped', () => {
  const idx = 'x &quot;/docs/platform/object-reference/references/standard-objects/object-a.html&quot; y /docs/platform/object-reference/references/standard-objects/object-a.html';
  assert.equal(parseIndex(idx).length, 1);
});

test('merge output validates, marks verified only parsed data, never invents', () => {
  const { object } = buildObjectSeed({ ...p, apiName: 'Sample' }, { url: URL1, date: '2026-12-14', curation: { cloud: { id: 'sales', note: null }, fieldLabels: { Score: 'Score' } } });
  assert.deepEqual(validateSeed(meta, [{ file: 'Sample.json', data: object }]).errors, []);
  const f = Object.fromEntries(object.fields.map((x) => [x.apiName, x]));
  assert.equal(f.Score.introducedIn, '61.0');
  assert.equal(f.OwnerId.introducedIn, null);
  assert.equal(f.OwnerId.label, null); // labels come only from curation
  assert.equal(f.Score.label, 'Score');
  assert.equal(f.OwnerId.polymorphic, true);
  assert.equal(f.OwnerId.childRelationshipName, null);
  assert.equal(object.cloud.source, 'curated_classification');
  assert.deepEqual(documentedVersions([object]), ['18.0', '61.0']);
});

test('unclassified objects get cloud null, not a guess', () => {
  const { object } = buildObjectSeed({ ...p, apiName: 'Sample' }, { url: URL1, date: '2026-12-14', curation: undefined });
  assert.equal(object.cloud, null);
  assert.deepEqual(validateSeed(meta, [{ file: 'Sample.json', data: object }]).errors, []);
});

test('fetch allow-list rejects other hosts, schemes and paths', () => {
  for (const bad of ['http://developer.salesforce.com/docs/x', 'https://evil.example/docs/x', 'https://developer.salesforce.com.evil.io/docs/x', 'https://developer.salesforce.com/other', 'https://u:p@developer.salesforce.com@evil.io/docs/x'])
    assert.throws(() => assertAllowedUrl(bad), bad);
  assert.doesNotThrow(() => assertAllowedUrl(URL1));
});

test('robots parser honours Disallow for *', () => {
  const ok = parseRobots('User-agent: *\nDisallow: /search*\nDisallow: /*?q=*\n');
  assert.equal(ok('/search/x'), false);
  assert.equal(ok('/docs/a?q=1'), false);
  assert.equal(ok('/docs/a'), true);
});
