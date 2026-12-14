// Parser for the PUBLIC Standard Object Reference pages (server-rendered HTML).
// Pure functions, no I/O, no network. Anything not found on the page is left null/absent:
// we never guess.
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…' };

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function textOf(html) {
  return decodeEntities(
    html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<\/(p|li|div|br)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''),
  ).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}
const oneLine = (html) => textOf(html).replace(/\n+/g, ' ').trim();

/** Split `html` into [{level, header, hash, body}] using <doc-heading> markers. */
export function splitSections(html) {
  const re = /<doc-heading\b([^>]*)>\s*<\/doc-heading>/gi;
  const marks = [];
  let m;
  while ((m = re.exec(html))) {
    const attr = (n) => new RegExp(`${n}="([^"]*)"`).exec(m[1])?.[1];
    marks.push({ header: decodeEntities(attr('header') ?? ''), hash: attr('hash') ?? '', level: Number(attr('aria-level') ?? 0), start: m.index, end: re.lastIndex });
  }
  return { head: html.slice(0, marks[0]?.start ?? html.length), sections: marks.map((k, i) => ({ ...k, body: html.slice(k.end, marks[i + 1]?.start ?? html.length) })) };
}

/** Top-level <li> inner HTML of the first <ul> in `html` (depth-aware, tolerates nested lists). */
export function topLevelItems(html) {
  const re = /<(\/?)(ul|ol|li)\b[^>]*>/gi;
  const items = [];
  let depth = 0, liStart = -1, m;
  while ((m = re.exec(html))) {
    const [, close, tag] = m; const t = tag.toLowerCase();
    if (t === 'li') {
      if (!close && depth === 1) liStart = re.lastIndex;
      else if (close && depth === 1 && liStart >= 0) { items.push(html.slice(liStart, m.index)); liStart = -1; }
    } else if (!close) depth++;
    else { depth--; if (depth === 0 && items.length) break; }
  }
  return items;
}

const LABELLED = /^\s*(?:<p>\s*)?<strong>\s*([^<:]+?)\s*:?\s*<\/strong>\s*:?\s*/i;

export function parseFieldBlock(body) {
  const f = {};
  for (const item of topLevelItems(body)) {
    const lm = LABELLED.exec(item);
    if (!lm) continue;
    const label = lm[1].toLowerCase();
    const rest = item.slice(lm[0].length);
    switch (label) {
      case 'type': f.type = oneLine(rest).replace(/\s+/g, ' ') || null; break;
      case 'properties': f.properties = oneLine(rest).split(',').map((x) => x.trim()).filter(Boolean); break;
      case 'introduced': { const v = /(\d+\.\d)/.exec(oneLine(rest)); if (v) f.introduced = v[1]; break; }
      case 'description': f.description = textOf(rest).replace(/\n+/g, '\n') || null; break;
      case 'relationship name': f.relationshipName = oneLine(rest) || null; break;
      case 'relationship type': f.relationshipType = oneLine(rest) || null; break;
      case 'refers to': {
        const names = [];
        const linkRe = /<a\b[^>]*>([\s\S]*?)<\/a>/gi; let a;
        while ((a = linkRe.exec(rest))) names.push(oneLine(a[1]));
        const plain = oneLine(rest.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, ',')).split(/,|\bor\b|\band\b/).map((x) => x.trim()).filter(Boolean);
        f.refersTo = [...new Set([...names, ...plain])];
        break;
      }
      case 'possible values': {
        const nested = topLevelItems(rest.slice(rest.search(/<ul/i) < 0 ? rest.length : rest.search(/<ul/i)));
        f.possibleValues = nested.map(oneLine).filter(Boolean);
        break;
      }
      default: (f.other ??= {})[lm[1]] = oneLine(rest);
    }
  }
  return f;
}

export function parseObjectPage(html) {
  const { head, sections } = splitSections(html);
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(head);
  if (!h1) throw new Error('No <h1> found: not a standard object page');
  const apiName = oneLine(h1[1]);
  const afterH1 = head.slice(h1.index + h1[0].length);
  const description = textOf(afterH1.match(/<p>[\s\S]*?<\/p>/i)?.[0] ?? '') || null;

  const out = { apiName, description, supportedCalls: null, specialAccessRules: [], fields: [], usage: null, associated: [] };
  let inFields = false;
  for (const s of sections) {
    if (s.level === 2) {
      inFields = s.header === 'Fields';
      if (s.header === 'Supported Calls') {
        out.supportedCalls = [...s.body.matchAll(/<code>([^<]+)<\/code>/g)].map((x) => x[1].replace(/\(\)$/, ''));
        if (!out.supportedCalls.length) out.supportedCalls = null;
      } else if (s.header === 'Special Access Rules') out.specialAccessRules = topLevelItems(s.body).map(oneLine).filter(Boolean);
      else if (s.header === 'Usage') out.usage = textOf(s.body) || null;
      else if (s.header === 'Associated Objects') {
        for (const it of topLevelItems(s.body)) {
          const name = oneLine(/<a\b[^>]*>([\s\S]*?)<\/a>/i.exec(it)?.[1] ?? '');
          if (!name) continue;
          out.associated.push({ name, introduced: /Introduced in API version (\d+\.\d)/i.exec(oneLine(it))?.[1] ?? null });
        }
      }
    } else if (s.level === 3 && inFields) {
      out.fields.push({ apiName: s.header, ...parseFieldBlock(s.body) });
    }
  }
  return out;
}

/** Object page links on the index (they ship inside escaped JSON, so match the path anywhere). */
export function parseIndex(html, base = 'https://developer.salesforce.com') {
  const seen = new Set();
  for (const m of html.matchAll(/\/docs\/platform\/object-reference\/references\/standard-objects\/object-[a-z0-9_-]+\.html/gi)) seen.add(new URL(m[0], base).href);
  return [...seen].sort().map((url) => ({ url }));
}
