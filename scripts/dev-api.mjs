#!/usr/bin/env node
// `npm run dev:api` — one command that gets a fresh clone running on localhost.
//   1. checks the Node.js version
//   2. checks dependencies are installed
//   3. builds the SQLite catalog from data/seed if it is missing or older than the seed
//   4. builds the web app (frontend/dist) if it is missing
//   5. starts the API + web app with auto-restart on http://127.0.0.1:3001
// No Salesforce org, login or network access is involved at any step.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const log = (m) => console.log(`[dev:api] ${m}`);
const fail = (m) => { console.error(`\n[dev:api] ERROR: ${m}\n`); process.exit(1); };

// 1. Node version (built-in node:sqlite needs >= 22.13)
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  fail(`Node.js ${process.versions.node} is too old. This project needs Node 22.13 or newer (https://nodejs.org). Check with: node -v`);
}

// 2. Dependencies
if (!fs.existsSync(path.join(root, 'node_modules', 'express'))) {
  fail('Dependencies are not installed. Run "npm install" in the project folder first, then "npm run dev:api".');
}

const run = (args) => {
  const r = spawnSync('npm', args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) fail(`"npm ${args.join(' ')}" failed (see the output above).`);
};

// 3. Database
const dbPath = process.env.SOU_DB_PATH ?? path.join(root, 'data', 'catalog.db');
const newest = (dir) => {
  let t = 0;
  if (!fs.existsSync(dir)) return t;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs);
  }
  return t;
};
const inputsTime = Math.max(newest(path.join(root, 'data', 'seed')), newest(path.join(root, 'data', 'curation')),
  fs.statSync(path.join(root, 'backend', 'src', 'schema.sql')).mtimeMs);
if (!fs.existsSync(dbPath) || fs.statSync(dbPath).mtimeMs < inputsTime) {
  log('Building the local catalog database from data/seed ...');
  run(['run', 'db:build']);
} else {
  log('Catalog database is up to date.');
}

// 4. Web app
if (!fs.existsSync(path.join(root, 'frontend', 'dist', 'index.html'))) {
  log('Building the web app (first run only, ~10-30 s) ...');
  run(['run', 'build:web']);
} else {
  log('Web app already built.');
}

// 5. Serve (auto-restarts when backend code changes)
const host = process.env.HOST ?? '127.0.0.1';
const port = process.env.PORT ?? '3001';
log(`Starting on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}  (Ctrl+C to stop)`);
const server = spawn(process.execPath, ['--watch', path.join('backend', 'src', 'server.js')], {
  cwd: root, stdio: 'inherit', env: { ...process.env, HOST: host, PORT: port },
});
server.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.kill(sig));
