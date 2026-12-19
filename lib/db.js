// @ts-check
// The only file that builds database clients (test/static/db-boundary.test.js).
//
//   corePool()          SimplexCore's own database (schema `core`), read and write.
//   readerPool(key)     a platform's database, through the read-only role its setup script made
//                       (setup/<key>.sql). Every session is read-only and short: SimplexCore never
//                       writes to a platform, and a slow platform query can't hold a connection.
import pg from 'pg';
import { databaseUrl, readerUrl } from './env.js';

/** @type {pg.Pool|null} */
let core = null;
/** @type {Map<string, pg.Pool>} */
const readers = new Map();

export function corePool() {
  if (core) return core;
  const url = databaseUrl();
  if (!url) throw new Error('SXC_DATABASE_URL is not set');
  core = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 10_000 });
  core.on('error', (e) => console.error('core pool:', e.message));
  return core;
}

/** @param {string} key @returns {pg.Pool|null} null when that platform's reader isn't configured */
export function readerPool(key) {
  const url = readerUrl(key);
  if (!url) return null;
  const have = readers.get(key);
  if (have) return have;
  const pool = new pg.Pool({
    connectionString: url,
    max: 2,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
  });
  pool.on('error', (e) => console.error(`reader pool ${key}:`, e.message));
  readers.set(key, pool);
  return pool;
}

/**
 * Run reads on a platform inside one read-only transaction with a short statement timeout: belt and braces
 * beside the role's own grants, and safe through Supabase's pooler (no startup options).
 * @template T
 * @param {pg.Pool} pool @param {(c: pg.PoolClient) => Promise<T>} fn @returns {Promise<T>}
 */
export async function readOnly(pool, fn) {
  const c = await pool.connect();
  try {
    await c.query('begin transaction read only');
    await c.query("set local statement_timeout = '15s'");
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function closePools() {
  const all = [core, ...readers.values()].filter(Boolean);
  core = null;
  readers.clear();
  await Promise.all(all.map((p) => /** @type {pg.Pool} */ (p).end().catch(() => {})));
}
