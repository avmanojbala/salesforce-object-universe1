import { useMemo, useRef, useState } from 'react';
import type { Cloud, Graph } from './types';

interface Props {
  cloud: Cloud; graph: Graph; selected: string | null;
  onSelect: (id: string) => void; onClose: () => void;
}

const W = 1000, H = 640, MAX_CONTEXT = 40;
interface N { id: string; label: string; member: boolean; x: number; y: number; vx: number; vy: number; degree: number }

// Deterministic radial layout (no randomness, no dependencies) so the picture is stable between renders.
function layout(members: string[], graph: Graph, labels: Map<string, string>) {
  const memberSet = new Set(members);
  const edges = graph.edges.filter((e) => e.source !== e.target && (memberSet.has(e.source) || memberSet.has(e.target)));
  const ctxScore = new Map<string, number>();
  for (const e of edges) for (const id of [e.source, e.target]) if (!memberSet.has(id)) ctxScore.set(id, (ctxScore.get(id) ?? 0) + 1);
  const ranked = [...ctxScore.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const context = ranked.slice(0, MAX_CONTEXT).map(([id]) => id);
  const hiddenContext = ranked.length - context.length;
  const keep = new Set([...members, ...context]);
  // Only draw relationships that touch a member of this cloud; context-to-context links would just be noise.
  const es = edges.filter((e) => keep.has(e.source) && keep.has(e.target));
  const nodes: N[] = [];
  const mid = new Map<string, number>();
  const sortedMembers = [...members].sort();
  sortedMembers.forEach((id, i) => mid.set(id, i));
  const nM = sortedMembers.length;
  // Members on an inner ring (or a single centre point), context objects on an outer ellipse placed near the members they link to.
  const rIn = nM <= 1 ? 0 : Math.min(60 + nM * 22, 190);
  sortedMembers.forEach((id, i) => {
    const a = (i / Math.max(nM, 1)) * Math.PI * 2 - Math.PI / 2;
    nodes.push({ id, label: labels.get(id) ?? id, member: true, x: W / 2 + Math.cos(a) * rIn, y: H / 2 + Math.sin(a) * rIn * 0.8, vx: 0, vy: 0, degree: 0 });
  });
  const angleOf = (id: string) => {
    const idxs = es.filter((e) => e.source === id || e.target === id).map((e) => mid.get(e.source === id ? e.target : e.source)).filter((v): v is number => v !== undefined);
    if (!idxs.length || nM === 0) return 0;
    // circular mean of linked members' angles (the rest of the ordering is by name for stability)
    let sx = 0, sy = 0;
    for (const i of idxs) { const a = (i / nM) * Math.PI * 2; sx += Math.cos(a); sy += Math.sin(a); }
    return Math.atan2(sy, sx);
  };
  const ctx = [...context].map((id) => ({ id, a: angleOf(id) })).sort((x, y) => x.a - y.a || x.id.localeCompare(y.id));
  ctx.forEach(({ id }, i) => {
    const a = (i / Math.max(ctx.length, 1)) * Math.PI * 2 - Math.PI / 2;
    nodes.push({ id, label: labels.get(id) ?? id, member: false, x: W / 2 + Math.cos(a) * 400, y: H / 2 + Math.sin(a) * 255, vx: 0, vy: 0, degree: 0 });
  });
  const idx = new Map(nodes.map((n, i) => [n.id, i]));
  for (const e of es) { nodes[idx.get(e.source)!].degree++; nodes[idx.get(e.target)!].degree++; }
  return { nodes, edges: es, byId: new Map(nodes.map((n) => [n.id, n])), hiddenContext };
}

export function CloudView({ cloud, graph, selected, onSelect, onClose }: Props) {
  const data = useMemo(() => {
    const labels = new Map(graph.nodes.map((n) => [n.id, n.label]));
    const members = graph.nodes.filter((n) => n.cloudId === cloud.id).map((n) => n.id);
    return { memberCount: members.length, ...layout(members, graph, labels) };
  }, [cloud.id, graph]);

  const [view, setView] = useState({ x: 0, y: 0, w: W, h: H });
  const [hover, setHover] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const focus = hover ?? selected;
  const linked = useMemo(() => {
    const s = new Set<string>();
    if (focus) for (const e of data.edges) { if (e.source === focus) s.add(e.target); if (e.target === focus) s.add(e.source); }
    return s;
  }, [focus, data.edges]);
  const isHot = (id: string) => !focus || id === focus || linked.has(id);

  const zoom = (f: number) => setView((v) => ({ x: v.x + (v.w - v.w * f) / 2, y: v.y + (v.h - v.h * f) / 2, w: v.w * f, h: v.h * f }));
  const onWheel = (e: React.WheelEvent) => zoom(e.deltaY > 0 ? 1.12 : 0.89);

  return (
    <section className="cloudview" aria-label={`${cloud.name} object relationships`}>
      <header className="cv-head">
        <div>
          <strong style={{ color: cloud.color }}>{cloud.name}</strong>
          <span className="muted"> · {data.memberCount} object{data.memberCount === 1 ? '' : 's'} · {data.edges.length} relationship{data.edges.length === 1 ? '' : 's'} shown</span>
        </div>
        <div className="cv-actions">
          <button className="btn" onClick={() => zoom(0.8)} aria-label="Zoom in">+</button>
          <button className="btn" onClick={() => zoom(1.25)} aria-label="Zoom out">−</button>
          <button className="btn" onClick={() => setView({ x: 0, y: 0, w: W, h: H })}>Reset</button>
          <button className="btn" onClick={onClose}>Back to globe</button>
        </div>
      </header>
      <svg
        className="cv-svg" viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} role="group" onWheel={onWheel}
        onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, moved: false }; }}
        onPointerMove={(e) => {
          const d = drag.current; if (!d) return;
          const dx = e.clientX - d.x, dy = e.clientY - d.y; if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
          if (!d.moved) return;
          const r = e.currentTarget.getBoundingClientRect();
          setView((v) => ({ ...v, x: v.x - (dx * v.w) / r.width, y: v.y - (dy * v.h) / r.height }));
          d.x = e.clientX; d.y = e.clientY;
        }}
        onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }}
      >
        <defs>
          <marker id="cv-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#5d7aa6" />
          </marker>
        </defs>
        {data.edges.map((e) => {
          const a = data.byId.get(e.source)!, b = data.byId.get(e.target)!;
          const hot = focus ? e.source === focus || e.target === focus : true;
          const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, pad = 22;
          return (
            <line key={`${e.source}>${e.target}`} x1={a.x} y1={a.y} x2={b.x - ((b.x - a.x) / len) * pad} y2={b.y - ((b.y - a.y) / len) * pad}
              stroke={hot ? '#5d7aa6' : '#243a5c'} strokeWidth={hot && focus ? 1.8 : 1} markerEnd="url(#cv-arrow)" opacity={hot ? 0.9 : 0.35}>
              <title>{`${e.source} → ${e.target} (${e.fields.join(', ')})`}</title>
            </line>
          );
        })}
        {data.nodes.map((n) => {
          const sel = n.id === selected;
          return (
            <g key={n.id} transform={`translate(${n.x},${n.y})`} className="cv-node" tabIndex={0} role="button" aria-label={`${n.label} (${n.id})`}
              opacity={isHot(n.id) ? 1 : 0.3}
              onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover(null)}
              onClick={() => { if (!drag.current?.moved) onSelect(n.id); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(n.id); } }}>
              <circle r={n.member ? 15 : 9} fill={n.member ? cloud.color : '#12233f'} stroke={sel ? '#ffd166' : n.member ? '#fff' : '#5d7aa6'} strokeWidth={sel ? 3.5 : 1.5} />
              <text y={n.member ? 30 : 22} textAnchor="middle" className={n.member ? 'cv-label member' : 'cv-label'}>{n.label}</text>
            </g>
          );
        })}
      </svg>
      <footer className="cv-legend">
        <span><i className="dot" style={{ background: cloud.color }} /> {cloud.name} objects</span>
        <span><i className="dot ctx" /> Related objects in other clouds / not classified{data.hiddenContext > 0 ? ` (top ${MAX_CONTEXT} by connections; ${data.hiddenContext} more not shown)` : ''}</span>
        <span className="muted">Arrow: lookup/master-detail field → target object · click an object for details · scroll to zoom, drag to pan</span>
      </footer>
    </section>
  );
}
