// Repeatable import: validated seed JSON -> fresh SQLite database.
// Usage: node src/import.js [--validate-only]
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DB_PATH, SCHEMA_PATH, SEED_DIR } from './paths.js';
import { validateSeed } from './validate.js';

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`Cannot read ${file}: ${e.message}`);
  }
}

export function loadSeed(dir = SEED_DIR) {
  const meta = readJson(path.join(dir, 'meta.json'));
  const objDir = path.join(dir, 'objects');
  const files = fs.readdirSync(objDir).filter((f) => f.endsWith('.json')).sort();
  const objects = files.map((f) => ({ file: f, data: readJson(path.join(objDir, f)) }));
  return { meta, objects };
}

export function buildDatabase({ meta, objects }, dbPath = DB_PATH) {
  // Build into a temp file, then atomically replace, so a failed import never corrupts a good DB.
  const tmp = `${dbPath}.tmp`;
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  fs.rmSync(tmp, { force: true });
  const db = new DatabaseSync(tmp);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(fs.readFileSync(SCHEMA_PATH, 'utf8'));

  const inCatalog = new Set(objects.map((o) => o.data.apiName));
  const run = (sql, ...params) => db.prepare(sql).run(...params);
  const prov = (p) => [p.source, p.docUrl, p.lastVerified, p.apiVersion, p.availability, p.verification];

  db.exec('BEGIN');
  try {
    meta.apiVersions.forEach((v, i) => run('INSERT INTO api_versions VALUES (?,?,?,?,?)', v.version, v.label, v.status, v.notes, i));
    meta.clouds.forEach((c) => run('INSERT INTO clouds VALUES (?,?,?,?)', c.id, c.name, c.color, c.description));
    meta.documentationReferences.forEach((d) =>
      run('INSERT INTO doc_references (entity_type, entity_key, title, url, kind) VALUES (?,?,?,?,?)', 'catalog', '', d.title, d.url, d.kind));
    run('INSERT INTO catalog_meta VALUES (?,?)', 'name', meta.name);
    run('INSERT INTO catalog_meta VALUES (?,?)', 'scopeStatement', meta.scopeStatement);
    run('INSERT INTO catalog_meta VALUES (?,?)', 'seedRevision', meta.seedRevision);
    run('INSERT INTO catalog_meta VALUES (?,?)', 'builtAt', new Date().toISOString());

    for (const { data: o } of objects) {
      run(`INSERT INTO objects (api_name,label,plural_label,description,is_custom,cloud_id,cloud_source,cloud_note,notes,
             source,doc_url,last_verified,api_version,availability,verification) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        o.apiName, o.label, o.pluralLabel, o.description, 0, o.cloud?.id ?? null, o.cloud?.source ?? null, o.cloud?.note ?? null, o.notes, ...prov(o.provenance));

      o.fields.forEach((f, i) => {
        const p = f.provenance ?? o.provenance;
        run(`INSERT INTO fields (object_api_name,api_name,label,data_type,description,properties_json,reference_to_json,
               relationship_name,child_relationship_name,polymorphic,introduced_in,possible_values_json,sort_order,source,doc_url,last_verified,api_version,availability,verification)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          o.apiName, f.apiName, f.label, f.dataType, f.description,
          f.properties ? JSON.stringify(f.properties) : null,
          f.referenceTo ? JSON.stringify(f.referenceTo) : null,
          f.relationshipName, f.childRelationshipName, f.polymorphic ? 1 : 0,
          f.introducedIn ?? null, f.possibleValues ? JSON.stringify(f.possibleValues) : null, i, ...prov(p));
        for (const target of f.referenceTo ?? []) {
          run(`INSERT INTO relationships (from_object,from_field,to_object,to_in_catalog,relationship_name,child_relationship_name,polymorphic,
                 source,doc_url,last_verified,api_version,availability,verification) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            o.apiName, f.apiName, target, inCatalog.has(target) ? 1 : 0, f.relationshipName, f.childRelationshipName, f.polymorphic ? 1 : 0, ...prov(p));
        }
      });

      for (const ap of o.apiProperties) {
        run(`INSERT INTO api_properties (object_api_name,name,value_json,source,doc_url,last_verified,api_version,availability,verification)
             VALUES (?,?,?,?,?,?,?,?,?)`, o.apiName, ap.name, ap.value == null ? null : JSON.stringify(ap.value), ...prov(ap.provenance));
      }
      for (const d of o.documentationReferences) {
        run('INSERT OR IGNORE INTO doc_references (entity_type,entity_key,title,url,kind,api_version) VALUES (?,?,?,?,?,?)',
          'object', o.apiName, d.title, d.url, d.kind, d.apiVersion);
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    db.close();
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  db.close();
  fs.renameSync(tmp, dbPath);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const validateOnly = process.argv.includes('--validate-only');
  const seed = loadSeed();
  const { errors } = validateSeed(seed.meta, seed.objects);
  if (errors.length) {
    console.error(`Seed validation failed (${errors.length} problem${errors.length === 1 ? '' : 's'}):`);
    errors.forEach((e) => console.error('  - ' + e));
    process.exit(1);
  }
  const fieldCount = seed.objects.reduce((n, o) => n + o.data.fields.length, 0);
  console.log(`Seed valid: ${seed.objects.length} objects, ${fieldCount} fields.`);
  if (!validateOnly) {
    buildDatabase(seed);
    console.log(`Database written to ${DB_PATH}`);
  }
}
