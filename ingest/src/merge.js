// Turns parsed documentation pages + the curation overlay into seed JSON objects.
// Rule: a value is written only if it was read from the page (officially_documented, verified)
// or comes from the explicitly maintained curation overlay (curated_classification, unverified).
export const PARSER_VERSION = '0.2.0';
const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

export function canonicalObjectUrl(apiName) {
  return `https://developer.salesforce.com/docs/platform/object-reference/references/standard-objects/object-${apiName.toLowerCase()}.html`;
}

const prov = (url, date, apiVersion = null) => ({
  source: 'officially_documented', docUrl: url, lastVerified: date, apiVersion, availability: 'available', verification: 'verified',
});

/**
 * @param parsed   output of parseObjectPage
 * @param ctx      { url, date (YYYY-MM-DD fetch date), curation (entry or undefined) }
 * @returns { object, warnings[] }
 */
export function buildObjectSeed(parsed, { url, date, curation }) {
  const warnings = [];
  const base = prov(url, date);
  const labels = curation?.fieldLabels ?? {};

  const fields = parsed.fields.map((f) => {
    const w = (m) => warnings.push(`${parsed.apiName}.${f.apiName}: ${m}`);
    let referenceTo = null;
    if (f.refersTo?.length) {
      const ok = f.refersTo.filter((t) => NAME.test(t));
      if (ok.length !== f.refersTo.length) w(`ignored non-API-name 'Refers to' tokens: ${f.refersTo.filter((t) => !NAME.test(t)).join(' | ')}`);
      if (ok.length) referenceTo = ok;
    }
    const dataType = f.type ?? null;
    if (dataType !== 'reference' && referenceTo) { w(`'Refers to' on non-reference type '${dataType}' dropped`); referenceTo = null; }
    if (dataType === 'reference' && !referenceTo) w('reference field with no parseable target; left undocumented');
    let polymorphic = f.relationshipType === 'polymorphic';
    if (polymorphic && (referenceTo?.length ?? 0) < 2) { w('flagged polymorphic but <2 targets parsed; polymorphic=false'); polymorphic = false; }
    if (f.relationshipName && !NAME.test(f.relationshipName)) { w(`relationship name '${f.relationshipName}' is not an API name; dropped`); }
    return {
      apiName: f.apiName,
      dataType,
      label: labels[f.apiName] ?? null,
      description: f.description ?? null,
      referenceTo,
      relationshipName: f.relationshipName && NAME.test(f.relationshipName) ? f.relationshipName : null,
      childRelationshipName: null, // not published on object pages
      polymorphic,
      properties: f.properties?.length ? f.properties : null,
      introducedIn: f.introduced ?? null,
      possibleValues: f.possibleValues?.length ? f.possibleValues : null,
      provenance: prov(`${url}#${f.apiName.toLowerCase()}`, date, f.introduced ?? null),
    };
  });

  const apiProperties = [];
  if (parsed.supportedCalls) apiProperties.push({ name: 'supportedCalls', value: parsed.supportedCalls.map((c) => `${c}()`), provenance: base });
  if (parsed.specialAccessRules.length) apiProperties.push({ name: 'specialAccessRules', value: parsed.specialAccessRules, provenance: base });
  if (parsed.associated.length) apiProperties.push({ name: 'associatedObjects', value: parsed.associated, provenance: base });
  if (parsed.usage) apiProperties.push({ name: 'usage', value: parsed.usage, provenance: base });

  const cur = curation;
  return {
    object: {
      apiName: parsed.apiName,
      label: cur?.label ?? null,
      pluralLabel: cur?.pluralLabel ?? null,
      description: parsed.description,
      isCustom: false,
      cloud: cur?.cloud ? { id: cur.cloud.id, source: 'curated_classification', note: cur.cloud.note ?? null } : null,
      provenance: base,
      notes: cur?.notes ?? null,
      apiProperties,
      documentationReferences: [{ title: `${parsed.apiName} — Standard Object Reference`, url, kind: 'object_reference', apiVersion: null }],
      fields,
    },
    warnings,
  };
}

/** Collect every API version the docs mention, to populate the api_versions catalog. */
export function documentedVersions(objects) {
  const set = new Set();
  for (const o of objects) {
    for (const f of o.fields) if (f.introducedIn) set.add(f.introducedIn);
    for (const p of o.apiProperties) if (p.name === 'associatedObjects') p.value.forEach((a) => a.introduced && set.add(a.introduced));
  }
  return [...set].sort((a, b) => parseFloat(a) - parseFloat(b));
}
