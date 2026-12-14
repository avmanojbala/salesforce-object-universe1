// Seed validation. Runs before anything is written to SQLite.
// Rejects malformed data and anything that would present guessed values as documented fact.
import { z } from 'zod';

export const SOURCES = ['officially_documented', 'derived_from_relationships', 'curated_classification', 'not_documented', 'not_applicable'];
export const AVAILABILITY = ['available', 'not_documented', 'not_applicable'];
export const VERIFICATION = ['unverified', 'verified', 'not_applicable'];

// Documentation links may only point at Salesforce documentation hosts over HTTPS.
const DOC_HOSTS = new Set(['developer.salesforce.com', 'help.salesforce.com']);
const docUrl = z.string().url().refine((u) => {
  const url = new URL(u);
  return url.protocol === 'https:' && DOC_HOSTS.has(url.hostname);
}, 'must be an https URL on developer.salesforce.com or help.salesforce.com');

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD');
const apiName = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/, 'invalid API name');
const apiVersion = z.string().regex(/^\d+\.\d$/, 'must look like 62.0');

export const provenance = z.object({
  source: z.enum(SOURCES),
  docUrl: docUrl.nullable(),
  lastVerified: isoDate.nullable(),
  apiVersion: apiVersion.nullable(),
  availability: z.enum(AVAILABILITY),
  verification: z.enum(VERIFICATION),
}).strict().superRefine((p, ctx) => {
  if (p.verification === 'verified' && !p.lastVerified) {
    ctx.addIssue({ code: 'custom', message: 'verification=verified requires lastVerified' });
  }
  if (p.lastVerified && p.verification === 'unverified') {
    ctx.addIssue({ code: 'custom', message: 'lastVerified is set but verification=unverified' });
  }
  if (p.source === 'not_documented' && p.availability === 'available') {
    ctx.addIssue({ code: 'custom', message: 'source=not_documented cannot have availability=available' });
  }
  if (p.source === 'officially_documented' && !p.docUrl) {
    ctx.addIssue({ code: 'custom', message: 'officially_documented entries must carry a docUrl' });
  }
});

const field = z.object({
  apiName,
  dataType: z.string().min(1).nullable(),
  label: z.string().min(1).nullable(),
  description: z.string().min(1).nullable(),
  referenceTo: z.array(apiName).min(1).nullable(),
  relationshipName: apiName.nullable(),
  childRelationshipName: apiName.nullable(),
  polymorphic: z.boolean(),
  properties: z.array(z.string().min(1)).nullable(),
  introducedIn: apiVersion.nullable().optional(), // only when the docs state it
  possibleValues: z.array(z.string().min(1)).nullable().optional(),
  provenance: provenance.optional(), // optional per-field override; defaults to the object's
}).strict().superRefine((f, ctx) => {
  if (f.dataType !== 'reference' && f.referenceTo) {
    ctx.addIssue({ code: 'custom', message: `non-reference field ${f.apiName} must not have referenceTo` });
  }
  if (f.polymorphic && (f.referenceTo?.length ?? 0) < 2) {
    ctx.addIssue({ code: 'custom', message: `polymorphic field ${f.apiName} needs 2+ targets` });
  }
});

export const objectFile = z.object({
  apiName,
  label: z.string().min(1).nullable(), // labels are not on the reference pages; curated overlay only
  pluralLabel: z.string().min(1).nullable(),
  description: z.string().min(1).nullable(),
  isCustom: z.literal(false), // custom objects are out of scope for the standard catalog
  cloud: z.object({
    id: z.string().min(1),
    source: z.literal('curated_classification'),
    note: z.string().nullable(),
  }).strict().nullable(), // null = not classified (never guessed)
  provenance,
  notes: z.string().nullable(),
  apiProperties: z.array(z.object({
    name: z.string().min(1),
    value: z.unknown(),
    provenance,
  }).strict()),
  documentationReferences: z.array(z.object({
    title: z.string().min(1),
    url: docUrl,
    kind: z.string().nullable(),
    apiVersion: apiVersion.nullable(),
  }).strict()),
  fields: z.array(field).min(1),
}).strict();

export const metaFile = z.object({
  schemaVersion: z.literal(1),
  seedRevision: z.string().min(1),
  name: z.string().min(1),
  scopeStatement: z.string().min(1),
  apiVersions: z.array(z.object({
    version: z.string().min(1),
    label: z.string().min(1),
    status: z.enum(['documented', 'not_documented']),
    notes: z.string().nullable(),
  }).strict()).min(1),
  clouds: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    description: z.string().nullable(),
  }).strict()).min(1),
  documentationReferences: z.array(z.object({
    title: z.string().min(1),
    url: docUrl,
    kind: z.string().nullable(),
  }).strict()),
}).strict();

/** Validate a whole seed set. Returns { errors: string[] }. */
export function validateSeed(meta, objects) {
  const errors = [];
  const fmt = (where, issues) => issues.forEach((i) => errors.push(`${where}: ${i.path.join('.') || '(root)'} — ${i.message}`));

  const m = metaFile.safeParse(meta);
  if (!m.success) fmt('meta.json', m.error.issues);

  const cloudIds = new Set((meta?.clouds ?? []).map((c) => c.id));
  const seen = new Set();
  for (const { file, data } of objects) {
    const r = objectFile.safeParse(data);
    if (!r.success) { fmt(file, r.error.issues); continue; }
    const o = r.data;
    if (file.replace(/\.json$/, '') !== o.apiName) errors.push(`${file}: file name must match apiName ${o.apiName}`);
    if (seen.has(o.apiName)) errors.push(`${file}: duplicate object ${o.apiName}`);
    seen.add(o.apiName);
    if (o.cloud && !cloudIds.has(o.cloud.id)) errors.push(`${file}: unknown cloud '${o.cloud.id}'`);
    const names = new Set();
    for (const f of o.fields) {
      if (names.has(f.apiName.toLowerCase())) errors.push(`${file}: duplicate field ${f.apiName}`);
      names.add(f.apiName.toLowerCase());
    }
    const props = new Set();
    for (const p of o.apiProperties) {
      if (props.has(p.name)) errors.push(`${file}: duplicate apiProperty ${p.name}`);
      props.add(p.name);
    }
  }
  return { errors };
}
