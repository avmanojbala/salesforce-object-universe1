import { useMemo, useState } from 'react';
import type { Cloud, Field, ObjectDetail, Rel } from './types';
import { api } from './api';
import { ND, ProvBadge, ProvDetails } from './Provenance';

type Tab = 'overview' | 'fields' | 'relationships' | 'api' | 'docs';

interface Props {
  obj: ObjectDetail; version: string; clouds: Cloud[]; known: Set<string>;
  onNavigate: (apiName: string) => void; onClose: () => void;
}

export function DetailPanel({ obj, version, clouds, known, onNavigate, onClose }: Props) {
  const [tab, setTab] = useState<Tab>('overview');
  const cloud = clouds.find((c) => c.id === obj.cloudId);
  const tabs: [Tab, string][] = [['overview', 'Overview'], ['fields', `Fields (${obj.fields.length})`], ['relationships', `Relationships (${obj.parents.length + obj.children.length})`], ['api', 'API properties'], ['docs', 'Docs']];

  return (
    <aside className="panel" aria-label={`${obj.label ?? obj.apiName} metadata`}>
      <header>
        <div>
          <h2>{obj.label ?? obj.apiName}</h2>
          <code>{obj.apiName}</code>
          {cloud && <span className="cloud-tag" style={{ borderColor: cloud.color, color: cloud.color }}>{cloud.name}</span>}
        </div>
        <a className="btn" href={api.csvUrl(obj.apiName, version)} download>Fields CSV</a>
        <button className="icon" onClick={onClose} aria-label="Close panel">×</button>
      </header>
      <nav role="tablist">
        {tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{label}</button>)}
      </nav>
      <div className="panel-body">
        {tab === 'overview' && (
          <>
            <p>{obj.description ?? <ND />}</p>
            <ProvBadge p={obj.provenance} />
            <dl className="kv">
              <dt>Plural label</dt><dd>{obj.pluralLabel ?? <ND />}</dd>
              <dt>Cloud (curated)</dt><dd>{cloud?.name ?? <ND />}{obj.cloudNote && <small className="note"> {obj.cloudNote}</small>}</dd>
              <dt>Fields in seed</dt><dd>{obj.fields.length}</dd>
            </dl>
            {obj.notes && <p className="callout">Seed note: {obj.notes}</p>}
            <h4>Provenance</h4>
            <ProvDetails p={obj.provenance} />
          </>
        )}
        {tab === 'fields' && <FieldsTab fields={obj.fields} known={known} onNavigate={onNavigate} />}
        {tab === 'relationships' && (
          <>
            <RelList title="Parents (this object references)" rels={obj.parents} dir="parent" known={known} onNavigate={onNavigate} />
            <RelList title="Children (reference this object)" rels={obj.children} dir="child" known={known} onNavigate={onNavigate} />
            <p className="note">Targets marked “not in catalog yet” are documented reference targets that have no entry in the local dataset.</p>
          </>
        )}
        {tab === 'api' && (
          <>
            {obj.apiProperties.map((p) => (
              <section key={p.name}>
                <h4>{p.name}</h4>
                {Array.isArray(p.value) ? <ul className="chips">{(p.value as string[]).map((v) => <li key={v}>{v}</li>)}</ul> : p.value == null ? <ND /> : <code>{JSON.stringify(p.value)}</code>}
                <ProvBadge p={p.provenance} />
              </section>
            ))}
            <p className="note">Per-API-version property changes are not recorded yet; none are inferred.</p>
          </>
        )}
        {tab === 'docs' && (
          <ul className="links">
            {obj.documentationReferences.map((d) => <li key={d.url}><a href={d.url} target="_blank" rel="noopener noreferrer">{d.title}</a><small>{d.url}</small></li>)}
            {obj.documentationReferences.length === 0 && <li><ND /></li>}
          </ul>
        )}
      </div>
    </aside>
  );
}

const STATUS: Record<string, string> = { available: 'Available', not_yet_introduced: 'Not yet introduced', not_documented: 'Not documented', none: '—' };

function FieldsTab({ fields, known, onNavigate }: { fields: Field[]; known: Set<string>; onNavigate: (n: string) => void }) {
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const shown = useMemo(() => {
    const t = filter.trim().toLowerCase();
    return t ? fields.filter((f) => f.apiName.toLowerCase().includes(t) || (f.label ?? '').toLowerCase().includes(t) || (f.dataType ?? '').includes(t)) : fields;
  }, [fields, filter]);
  return (
    <>
      <input className="filter" placeholder="Filter fields by name, label or type" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter fields" />
      <table className="fields">
        <thead><tr><th>API name</th><th>Label</th><th>Type</th><th>Introduced</th><th>In selected version</th></tr></thead>
        <tbody>
          {shown.map((f) => (
            <FieldRow key={f.apiName} f={f} open={open === f.apiName} toggle={() => setOpen(open === f.apiName ? null : f.apiName)} known={known} onNavigate={onNavigate} />
          ))}
        </tbody>
      </table>
      {shown.length === 0 && <p className="note">No fields match.</p>}
    </>
  );
}

function FieldRow({ f, open, toggle, known, onNavigate }: { f: Field; open: boolean; toggle: () => void; known: Set<string>; onNavigate: (n: string) => void }) {
  return (
    <>
      <tr className={open ? 'open' : ''} onClick={toggle} tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle())} aria-expanded={open}>
        <td><code>{f.apiName}</code></td><td>{f.label ?? <ND />}</td><td>{f.dataType ?? <ND />}</td><td>{f.introducedIn ? `API ${f.introducedIn}` : <ND />}</td><td>{STATUS[f.versionStatus ?? 'none']}</td>
      </tr>
      {open && (
        <tr className="detail"><td colSpan={5}>
          <p>{f.description ?? <ND />}</p>
          <dl className="kv">
            <dt>Properties</dt><dd>{f.properties ? f.properties.join(', ') : <ND />}</dd>
            {f.referenceTo && <><dt>References</dt><dd>{f.referenceTo.map((t) => known.has(t)
              ? <button key={t} className="link" onClick={(e) => { e.stopPropagation(); onNavigate(t); }}>{t}</button>
              : <span key={t} className="muted">{t} (not in catalog yet) </span>)}{f.polymorphic && <small className="note"> polymorphic</small>}</dd></>}
            {f.relationshipName && <><dt>Relationship name</dt><dd>{f.relationshipName}</dd></>}
            {f.referenceTo && <><dt>Child relationship name</dt><dd>{f.childRelationshipName ?? <ND />}</dd></>}
          </dl>
          <ProvBadge p={f.provenance} />
        </td></tr>
      )}
    </>
  );
}

function RelList({ title, rels, dir, known, onNavigate }: { title: string; rels: Rel[]; dir: 'parent' | 'child'; known: Set<string>; onNavigate: (n: string) => void }) {
  return (
    <section>
      <h4>{title}</h4>
      {rels.length === 0 && <p className="note">None recorded in the local catalog.</p>}
      <ul className="rels">
        {rels.map((r) => {
          const other = dir === 'parent' ? r.toObject : r.fromObject;
          const nav = known.has(other);
          return (
            <li key={`${r.fromObject}.${r.fromField}.${r.toObject}`}>
              {nav ? <button className="link" onClick={() => onNavigate(other)}>{other}</button> : <span className="muted">{other} <small>(not in catalog yet)</small></span>}
              <span className="via"> via <code>{r.fromObject}.{r.fromField}</code>{r.polymorphic && ' (polymorphic)'}</span>
              {dir === 'child' && <small className="note"> child relationship name: {r.childRelationshipName ?? 'not documented'}</small>}
              <ProvBadge p={r.provenance} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
