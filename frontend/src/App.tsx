import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { Globe } from './Globe';
import { DetailPanel } from './DetailPanel';
import { CloudView } from './CloudView';
import type { CatalogInfo, Graph, ObjectDetail, SearchResult } from './types';

export default function App() {
  const [catalog, setCatalog] = useState<CatalogInfo | null>(null);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<ObjectDetail | null>(null);
  const [cloud, setCloud] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState('');
  const host = useRef<HTMLDivElement>(null);
  const globe = useRef<Globe | null>(null);
  const known = useMemo(() => new Set(graph?.nodes.map((n) => n.id) ?? []), [graph]);

  useEffect(() => {
    Promise.all([api.catalog(), api.graph()]).then(([c, g]) => { setCatalog(c); setGraph(g); setVersion(c.apiVersions[0]?.version ?? ''); })
      .catch((e) => setError(String(e.message ?? e)));
  }, []);

  useEffect(() => {
    if (!catalog || !graph || !host.current) return;
    const g = new Globe(host.current, graph, catalog.clouds, (id) => setSelected(id));
    globe.current = g;
    return () => { g.dispose(); globe.current = null; };
  }, [catalog, graph]);

  useEffect(() => {
    globe.current?.setSelected(selected);
    if (!selected) { setDetail(null); return; }
    api.object(selected, version).then(setDetail).catch((e) => setError(String(e.message ?? e)));
  }, [selected, catalog, graph, version]);

  useEffect(() => {
    if (!graph) return;
    globe.current?.setFilter(cloud ? new Set(graph.nodes.filter((n) => (cloud === '__none' ? !n.cloudId : n.cloudId === cloud)).map((n) => n.id)) : null);
  }, [cloud, graph, catalog]);

  useEffect(() => {
    const t = query.trim();
    if (!t) { setResults(null); return; }
    const h = setTimeout(() => api.search(t).then(setResults).catch(() => setResults(null)), 150);
    return () => clearTimeout(h);
  }, [query]);

  const pick = (id: string) => { setSelected(id); setQuery(''); setResults(null); };
  const activeCloud = catalog?.clouds.find((c) => c.id === cloud) ?? null;
  const ver = catalog?.apiVersions.find((v) => v.version === version);

  if (error) return <div className="fatal" role="alert">Could not load the local catalog: {error}<br />Run <code>npm run db:build</code> and restart the server.</div>;
  if (!catalog) return <div className="fatal">Loading local catalog…</div>;

  return (
    <div className="app">
      <header className="top">
        <h1>Salesforce Object Universe <span className="tag">offline catalog</span></h1>
        <div className="search">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search objects and fields…" aria-label="Search objects and fields" />
          {results && (
            <ul className="results" role="listbox">
              {results.objects.map((o) => <li key={o.apiName}><button onClick={() => pick(o.apiName)}><b>{o.apiName}</b> <small>object</small></button></li>)}
              {results.fields.map((f) => <li key={`${f.object}.${f.apiName}`}><button onClick={() => pick(f.object)}>{f.object}.<b>{f.apiName}</b> <small>{f.dataType}</small></button></li>)}
              {results.objects.length + results.fields.length === 0 && <li className="empty">No matches in the local catalog</li>}
            </ul>
          )}
        </div>
        <label className="ver">API version
          <select value={version} onChange={(e) => setVersion(e.target.value)}>
            {catalog.apiVersions.map((v) => <option key={v.version} value={v.version}>{v.label}</option>)}
          </select>
        </label>
        <a className="btn" href={api.exportUrl} download>Export JSON</a>
      </header>

      <div className="chips bar" role="group" aria-label="Filter by cloud">
        <button className={!cloud ? 'active' : ''} onClick={() => setCloud(null)}>All clouds</button>
        {graph!.nodes.some((x) => !x.cloudId) && <button className={cloud === '__none' ? 'active' : ''} onClick={() => setCloud(cloud === '__none' ? null : '__none')}>Not classified <small>{graph!.nodes.filter((x) => !x.cloudId).length}</small></button>}
        {catalog.clouds.map((c) => {
          const n = graph!.nodes.filter((x) => x.cloudId === c.id).length;
          return <button key={c.id} disabled={n === 0} className={cloud === c.id ? 'active' : ''} style={{ ['--c' as string]: c.color }} onClick={() => setCloud(cloud === c.id ? null : c.id)}>{c.name} <small>{n}</small></button>;
        })}
      </div>

      <main>
        <div className="stage">
          <div className="globe" ref={host} />
          {activeCloud && graph && <CloudView cloud={activeCloud} graph={graph} selected={selected} onSelect={setSelected} onClose={() => { setCloud(null); }} />}
          {!detail && !activeCloud && <div className="hint">Drag to rotate · scroll to zoom · click an object</div>}
        </div>
        {detail && <DetailPanel obj={detail} version={version} clouds={catalog.clouds} known={known} onNavigate={(n) => setSelected(n)} onClose={() => setSelected(null)} />}
      </main>

      <footer>
        <span>{catalog.counts.objects} objects · {catalog.counts.fields} fields · {catalog.counts.relationships} relationships · seed {catalog.meta.seedRevision}</span>
        {ver?.status === 'not_documented' && <span className="warnText">{ver.notes}</span>}
        <details><summary>Scope &amp; limits</summary><p>{catalog.meta.scopeStatement}</p></details>
      </footer>
    </div>
  );
}
