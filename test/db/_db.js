// Database test harness: a fresh database for SimplexCore and one per platform fixture, on the dev Postgres
// (`npm run db:dev`) or CI's service. Fails loudly when there is no Postgres, rather than skipping.
import pg from 'pg';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ADMIN_URL = process.env.TEST_PG_ADMIN_URL || 'postgres://postgres@localhost:54329/postgres';
const urlFor = (db) => { const u = new URL(ADMIN_URL); u.pathname = `/${db}`; return u.toString(); };

async function admin(sql) {
  const c = new pg.Client({ connectionString: ADMIN_URL });
  await c.connect().catch((e) => { throw new Error(`No test Postgres at ${ADMIN_URL} (run: npm run db:dev): ${e.message}`); });
  try { await c.query(sql); } finally { await c.end(); }
}

/** A fresh, empty database; returns its URL. @param {string} name */
export async function freshDb(name) {
  await admin(`drop database if exists ${name} with (force)`);
  await admin(`create database ${name}`);
  return urlFor(name);
}

/** Run SQL files in a database as the owner. @param {string} url @param {string[]} files */
export async function runSql(url, files) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try { for (const f of files) await c.query(readFileSync(f, 'utf8')); } finally { await c.end(); }
}

/** A platform fixture database with the setup script applied; returns { ownerUrl, readerUrl }. @param {string} key */
export async function platformDb(key) {
  const ownerUrl = await freshDb(`sxc_test_${key}`);
  await runSql(ownerUrl, [join(HERE, 'fixtures', 'supabase-auth.sql'), join(HERE, 'fixtures', `${key}.sql`), join(HERE, '..', '..', 'setup', `${key}.sql`)]);
  // The owner sets a password in production (docs/OWNER-STEPS.md); do the same here so password-auth Postgres (CI) works.
  await runSqlText(ownerUrl, "alter role simplexcore_reader with password 'reader-test-only'");
  const u = new URL(ownerUrl); u.username = 'simplexcore_reader'; u.password = 'reader-test-only';
  return { ownerUrl, readerUrl: u.toString() };
}

/** @param {string} url @param {string} sql */
async function runSqlText(url, sql) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try { await c.query(sql); } finally { await c.end(); }
}

export const fixture = (name) => join(HERE, 'fixtures', name);
export { pg };
