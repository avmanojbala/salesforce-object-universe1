import type { Provenance } from './types';

const SOURCE_LABEL: Record<Provenance['source'], string> = {
  officially_documented: 'Officially documented',
  derived_from_relationships: 'Derived from documented relationships',
  curated_classification: 'Curated classification',
  not_documented: 'Not documented',
  not_applicable: 'Not applicable',
};

export function ProvBadge({ p }: { p: Provenance }) {
  const unverified = p.verification === 'unverified';
  return (
    <span className="prov">
      <span className={`badge src-${p.source}`}>{SOURCE_LABEL[p.source]}</span>
      {p.verification !== 'not_applicable' && (
        <span className={`badge ${unverified ? 'warn' : 'ok'}`} title={p.lastVerified ? `Last verified ${p.lastVerified}` : 'Not yet checked against the live documentation'}>
          {unverified ? 'Unverified' : `Verified ${p.lastVerified}`}
        </span>
      )}
    </span>
  );
}

export function ProvDetails({ p }: { p: Provenance }) {
  const nd = <em className="nd">Not documented</em>;
  return (
    <dl className="kv">
      <dt>Source</dt><dd>{SOURCE_LABEL[p.source]}</dd>
      <dt>Documentation</dt><dd>{p.docUrl ? <a href={p.docUrl} target="_blank" rel="noopener noreferrer">{p.docUrl}</a> : nd}</dd>
      <dt>Last verified</dt><dd>{p.lastVerified ?? 'Never'}</dd>
      <dt>API version</dt><dd>{p.apiVersion ?? nd}</dd>
      <dt>Availability</dt><dd>{p.availability.replace('_', ' ')}</dd>
      <dt>Verification</dt><dd>{p.verification}</dd>
    </dl>
  );
}

export const ND = () => <em className="nd">Not documented</em>;
