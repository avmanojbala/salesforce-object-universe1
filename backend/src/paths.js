import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '..', '..');
export const SEED_DIR = process.env.SOU_SEED_DIR ?? path.join(REPO_ROOT, 'data', 'seed');
export const DB_PATH = process.env.SOU_DB_PATH ?? path.join(REPO_ROOT, 'data', 'catalog.db');
export const SCHEMA_PATH = path.join(here, 'schema.sql');
export const WEB_DIST = process.env.SOU_WEB_DIST ?? path.join(REPO_ROOT, 'frontend', 'dist');
