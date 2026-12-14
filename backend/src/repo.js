// Read-only data access over the local SQLite catalog. All queries are parameterized.
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH } from './paths.js';

const PROV = 'source, doc_url AS docUrl, last_verified AS lastVerified, api_version AS apiVersion, availability, verification';
const json = (s) => (s == null ? null : JSON.parse(s));

export function openRepo(dbPath = DB_PATH) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const all = (sql, ...p) => db.prepare(sql).all(...p);
  const get = (sql, ...p) => db.prepare(sql).get(...p);
  const esc = (q) => q.replace(/[\\%_]/g, (c) => '\\' + c);

  const prov = (r) => ({ source: r.source, docUrl: r.docUrl, lastVerified: r.lastVerified, apiVersion: r.apiVersion, availability: r.availability, verification: r.verification });

  const listObjects = ({ q, cloud } = {}) => {
    const where = []; const params = [];
    if (cloud) { where.push('o.cloud_id = ?'); params.push(cloud); }
    if (q) {
      where.push(`(o.api_name LIKE ? ESCAPE '\\' OR o.label LIKE ? ESCAPE '\\' OR o.description LIKE ? ESCAPE '\\')`);
      const l = `%${esc(q)}%`; params.push(l, l, l);
    }
    return all(`SELECT o.api_name AS apiName, COALESCE(o.label, o.api_name) AS label, o.plural_label AS pluralLabel, o.description, o.cloud_id AS cloudId,
                  (SELECT COUNT(*) FROM fields f WHERE f.object_api_name = o.api_name) AS fieldCount
                FROM objects o ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.api_name`, ...params);
  };

  const searchFields = (q, limit = 25) => all(
    `SELECT object_api_name AS object, api_name AS apiName, label, data_type AS dataType FROM fields
     WHERE api_name LIKE ? ESCAPE '\\' OR label LIKE ? ESCAPE '\\' ORDER BY api_name LIMIT ?`, `%${esc(q)}%`, `%${esc(q)}%`, limit);

  // Version-aware status derived ONLY from documented introduction versions.
  const verNum = (v) => v.split('.').map(Number).reduce((a, n, i) => a + n / (i ? 1000 : 1), 0);
  const versionStatus = (introducedIn, version) => {
    if (!version || version === 'unspecified') return null;
    if (!introducedIn) return 'not_documented';
    return verNum(introducedIn) <= verNum(version) ? 'available' : 'not_yet_introduced';
  };

  const getObject = (apiName, version = null) => {
    const o = get(`SELECT api_name AS apiName, label, plural_label AS pluralLabel, description, cloud_id AS cloudId, cloud_source AS cloudSource,
                     cloud_note AS cloudNote, notes, ${PROV} FROM objects WHERE api_name = ?`, apiName);
    if (!o) return null;
    const fields = all(`SELECT api_name AS apiName, label, data_type AS dataType, description, properties_json, reference_to_json,
                          relationship_name AS relationshipName, child_relationship_name AS childRelationshipName, polymorphic,
                          introduced_in AS introducedIn, possible_values_json, ${PROV}
                        FROM fields WHERE object_api_name = ? ORDER BY sort_order`, apiName).map((f) => ({
      apiName: f.apiName, label: f.label, dataType: f.dataType, description: f.description,
      properties: json(f.properties_json), referenceTo: json(f.reference_to_json),
      relationshipName: f.relationshipName, childRelationshipName: f.childRelationshipName, polymorphic: !!f.polymorphic,
      introducedIn: f.introducedIn, possibleValues: json(f.possible_values_json), versionStatus: versionStatus(f.introducedIn, version), provenance: prov(f),
    }));
    const rel = (r) => ({ ...r, polymorphic: !!r.polymorphic, toInCatalog: !!r.toInCatalog, provenance: prov(r) });
    const parents = all(`SELECT from_object AS fromObject, from_field AS fromField, to_object AS toObject, to_in_catalog AS toInCatalog,
                           relationship_name AS relationshipName, child_relationship_name AS childRelationshipName, polymorphic, ${PROV}
                         FROM relationships WHERE from_object = ? ORDER BY from_field`, apiName).map(rel);
    // Child view is derived by reversing documented reference fields.
    const children = all(`SELECT from_object AS fromObject, from_field AS fromField, to_object AS toObject, 1 AS toInCatalog,
                            relationship_name AS relationshipName, child_relationship_name AS childRelationshipName, polymorphic,
                            'derived_from_relationships' AS source, doc_url AS docUrl, last_verified AS lastVerified, api_version AS apiVersion,
                            availability, verification
                          FROM relationships WHERE to_object = ? ORDER BY from_object, from_field`, apiName).map(rel);
    const apiProperties = all(`SELECT name, value_json, ${PROV} FROM api_properties WHERE object_api_name = ? ORDER BY name`, apiName)
      .map((p) => ({ name: p.name, value: json(p.value_json), provenance: prov(p) }));
    const docs = all(`SELECT title, url, kind, api_version AS apiVersion FROM doc_references WHERE entity_type='object' AND entity_key = ?`, apiName);
    return { ...o, provenance: prov(o), fields, parents, children, apiProperties, documentationReferences: docs };
  };

  const graph = () => {
    const nodes = all(`SELECT o.api_name AS id, COALESCE(o.label, o.api_name) AS label, o.cloud_id AS cloudId,
                         (SELECT COUNT(*) FROM fields f WHERE f.object_api_name = o.api_name) AS fieldCount FROM objects o ORDER BY o.api_name`);
    const edges = all(`SELECT from_object AS source, to_object AS target, COUNT(*) AS count, GROUP_CONCAT(from_field) AS fields
                       FROM relationships WHERE to_in_catalog = 1 AND from_object <> to_object GROUP BY from_object, to_object`)
      .map((e) => ({ ...e, fields: e.fields.split(',') }));
    return { nodes, edges };
  };

  const catalog = () => ({
    meta: Object.fromEntries(all('SELECT key, value FROM catalog_meta').map((r) => [r.key, r.value])),
    clouds: all('SELECT id, name, color, description FROM clouds'),
    apiVersions: all('SELECT version, label, status, notes FROM api_versions ORDER BY sort_order'),
    counts: {
      objects: get('SELECT COUNT(*) n FROM objects').n,
      fields: get('SELECT COUNT(*) n FROM fields').n,
      relationships: get('SELECT COUNT(*) n FROM relationships').n,
    },
    documentationReferences: all(`SELECT title, url, kind FROM doc_references WHERE entity_type='catalog'`),
  });

  const exportAll = () => ({
    exportedAt: new Date().toISOString(),
    ...catalog(),
    objects: all('SELECT api_name FROM objects ORDER BY api_name').map((r) => getObject(r.api_name)),
  });

  return { listObjects, searchFields, getObject, graph, catalog, exportAll, close: () => db.close() };
}
