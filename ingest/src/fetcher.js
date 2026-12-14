// Safe, polite, cache-first fetcher for PUBLIC Salesforce documentation pages.
// It sends no credentials and no cookies, only GETs allow-listed doc URLs, and never talks to any org.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ALLOWED_HOST = 'developer.salesforce.com';
const MAX_BYTES = 6 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const USER_AGENT = 'SalesforceObjectUniverse-ingest/0.2 (offline documentation catalog builder; read-only GET)';

export function assertAllowedUrl(raw) {
  const u = new URL(raw);
  if (u.protocol !== 'https:' || u.hostname !== ALLOWED_HOST || !u.pathname.startsWith('/docs/')) {
    throw new Error(`Refusing to fetch ${raw}: only https://${ALLOWED_HOST}/docs/ is allowed`);
  }
  u.hash = '';
  return u;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** Convert robots.txt Disallow rules for `User-agent: *` into matchers. */
export function parseRobots(text) {
  const rules = [];
  let applies = false;
  for (const raw of text.split('\n')) {
    const line = raw.split('#')[0].trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const [, k, v] = m;
    if (/^user-agent$/i.test(k)) applies = v === '*';
    else if (applies && /^disallow$/i.test(k) && v) {
      const re = new RegExp('^' + v.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*'));
      rules.push(re);
    }
  }
  return (pathAndQuery) => !rules.some((re) => re.test(pathAndQuery));
}

export class Fetcher {
  constructor({ cacheDir, delayMs = 1000, offline = false, refresh = false, log = () => {} }) {
    Object.assign(this, { cacheDir, delayMs, offline, refresh, log });
    this.lastNetwork = 0;
    this.robots = null;
    fs.mkdirSync(cacheDir, { recursive: true });
  }

  cachePaths(url) {
    const key = crypto.createHash('sha1').update(url).digest('hex');
    return { body: path.join(this.cacheDir, `${key}.html`), meta: path.join(this.cacheDir, `${key}.json`) };
  }

  async raw(url) {
    // Manual redirect handling so every hop is re-checked against the allow-list.
    let current = assertAllowedUrl(url);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const wait = this.lastNetwork + this.delayMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastNetwork = Date.now();
      const res = await fetch(current, {
        redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(30_000),
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,text/plain' },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        current = assertAllowedUrl(new URL(res.headers.get('location'), current).href);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${current.href}`);
      const chunks = []; let size = 0;
      for await (const c of res.body) {
        size += c.length;
        if (size > MAX_BYTES) throw new Error(`Response for ${current.href} exceeds ${MAX_BYTES} bytes`);
        chunks.push(c);
      }
      return { body: Buffer.concat(chunks), finalUrl: current.href, status: res.status, contentType: res.headers.get('content-type') ?? '' };
    }
    throw new Error(`Too many redirects for ${url}`);
  }

  async checkRobots(u) {
    if (this.robots === null) {
      this.robots = (() => true);
      try {
        const res = await fetch('https://developer.salesforce.com/robots.txt', { credentials: 'omit', signal: AbortSignal.timeout(15_000), headers: { 'User-Agent': USER_AGENT } });
        if (res.ok) this.robots = parseRobots(await res.text());
      } catch { this.log('robots.txt unavailable; continuing with the documented allow-list only'); }
    }
    if (!this.robots(u.pathname + u.search)) throw new Error(`robots.txt disallows ${u.href}`);
  }

  /** Returns { html, finalUrl, fetchedAt, sha256, fromCache }. */
  async get(url) {
    const u = assertAllowedUrl(url);
    const p = this.cachePaths(u.href);
    if (!this.refresh && fs.existsSync(p.body) && fs.existsSync(p.meta)) {
      const meta = JSON.parse(fs.readFileSync(p.meta, 'utf8'));
      return { html: fs.readFileSync(p.body, 'utf8'), ...meta, fromCache: true };
    }
    if (this.offline) throw new Error(`Offline mode and no cached copy of ${u.href}`);
    await this.checkRobots(u);
    const r = await this.raw(u.href);
    if (!/text\/html/i.test(r.contentType)) throw new Error(`Unexpected content type '${r.contentType}' for ${u.href}`);
    const meta = { url: u.href, finalUrl: r.finalUrl, fetchedAt: new Date().toISOString(), sha256: sha256(r.body), status: r.status };
    fs.writeFileSync(p.body, r.body);
    fs.writeFileSync(p.meta, JSON.stringify(meta, null, 2));
    return { html: r.body.toString('utf8'), ...meta, fromCache: false };
  }
}
