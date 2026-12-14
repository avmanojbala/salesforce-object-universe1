// Guard: fails if code or dependencies introduce Salesforce org connectivity.
// Scans application source and package manifests. Docs and seed data are exempt (they legitimately mention these terms).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCAN = ['ingest/src', 'ingest/package.json', 'backend/src', 'backend/package.json', 'frontend/src', 'frontend/package.json', 'frontend/index.html', 'package.json', 'Dockerfile', 'docker-compose.yml'];
const FORBIDDEN = [
  /jsforce/i, /@salesforce\/(core|cli|jwt)/i, /\bsfdx\b/i, /login\.salesforce\.com/i, /test\.salesforce\.com/i,
  /\.my\.salesforce\.com/i, /\/services\/(data|oauth2|Soap)\b/i, /grant[_-]type/i, /refresh_token/i, /access_token/i,
  /jwt-bearer/i, /client_secret/i, /connected[\s_-]?app/i, /\bsf\s+org\s+login\b/i,
];
const hits = [];
const walk = (p) => {
  const abs = path.join(root, p);
  if (!fs.existsSync(abs)) return;
  if (fs.statSync(abs).isDirectory()) return fs.readdirSync(abs).forEach((f) => f !== 'node_modules' && f !== 'dist' && walk(path.join(p, f)));
  fs.readFileSync(abs, 'utf8').split('\n').forEach((line, i) => FORBIDDEN.forEach((re) => re.test(line) && hits.push(`${p}:${i + 1}  ${re}`)));
};
SCAN.forEach(walk);
if (hits.length) { console.error('Offline guard FAILED — Salesforce connectivity patterns found:\n' + hits.join('\n')); process.exit(1); }
console.log('Offline guard passed: no Salesforce org connectivity patterns in source or manifests.');
