import type { CatalogInfo, Graph, ObjectDetail, SearchResult } from './types';

async function get<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  return r.json() as Promise<T>;
}
export const api = {
  catalog: () => get<CatalogInfo>('/api/catalog'),
  graph: () => get<Graph>('/api/graph'),
  object: (n: string, version = '') => get<ObjectDetail>(`/api/objects/${encodeURIComponent(n)}${version ? `?version=${encodeURIComponent(version)}` : ''}`),
  csvUrl: (n: string, version = '') => `/api/objects/${encodeURIComponent(n)}/export.csv${version ? `?version=${encodeURIComponent(version)}` : ''}`,
  search: (q: string) => get<SearchResult>(`/api/search?q=${encodeURIComponent(q)}`),
  exportUrl: '/api/export',
};
