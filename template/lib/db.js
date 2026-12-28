// @ts-check
// The only file that builds a database client. Two doors:
//
//   tenantDb({ tenantId, role, userId })   what a tenant's request uses. Every statement runs as the database role
//       exampleco_app, inside a transaction that names the tenant and the member's role, so row-level security decides
//       what it can see and change. SQL that forgets the tenant still can't reach another tenant's rows.
//   platformQuery(sql, params)             unscoped, for work that really is across tenants: the registry, sign-in,
//       the console, the outbox. test/static/guards.test.js lists the files allowed to use it.
import pg from 'pg';
import { env } from './env.js';

export const APP_ROLE = 'exampleco_app';
/** @type {pg.Pool | null} */ let pool = null;

function getPool() {
  if (pool) return pool;
  const url = env('databaseUrl');
  if (!url) throw new Error('the database address is not set');
  /** @type {pg.PoolConfig} */ let config = { connectionString: url };
  const ca = env('databaseCa');
  if (ca) { // check the server's certificate; pg would let an sslmode in the address override this
    const u = new URL(url);
    for (const k of ['sslmode', 'sslrootcert', 'ssl', 'uselibpqcompat']) u.searchParams.delete(k);
    config = { connectionString: u.toString(), ssl: { ca: ca.replace(/\\n/g, '\n'), rejectUnauthorized: true } };
  }
  pool = new pg.Pool({ ...config, max: 10, connectionTimeoutMillis: 10_000 });
  pool.on('error', (e) => console.error('database pool:', e.message));
  return pool;
}

/** @param {string} sql @param {unknown[]} [params] @returns {Promise<pg.QueryResult<any>>} */
export const platformQuery = (sql, params = []) => getPool().query(sql, params);

/** One connection, for the migration runner's session lock. The caller releases it. */
export const platformSession = () => getPool().connect();

/** One transaction on one connection. @template T @param {(q: typeof platformQuery) => Promise<T>} fn @returns {Promise<T>} */
export async function platformTx(fn) {
  const c = await getPool().connect();
  let broken = false;
  try {
    await c.query('begin');
    const out = await fn((sql, params = []) => c.query(sql, params));
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback').catch(() => { broken = true; });
    throw e;
  } finally { c.release(broken); }
}

/**
 * @param {{ tenantId: string, role?: 'guest' | 'staff' | 'manager' | 'owner', userId?: string | null }} who
 *   role 'guest' is a visitor to the public site: only what a table's policy calls public.
 */
export function tenantDb({ tenantId, role = 'guest', userId = null }) {
  if (!/^[0-9a-f-]{36}$/i.test(String(tenantId))) throw new Error('tenantDb needs a tenant id');
  /** @template T @param {(q: typeof platformQuery) => Promise<T>} fn */
  const tx = (fn) => platformTx(async (q) => {
    await q(`select set_config('app.tenant_id', $1, true), set_config('app.member_role', $2, true), set_config('request.jwt.claims', $3, true)`,
      [tenantId, role, userId ? JSON.stringify({ sub: userId }) : '']);
    await q(`set local role ${APP_ROLE}`);
    return fn(q);
  });
  return Object.freeze({ tenantId, role, tx, /** @param {string} sql @param {unknown[]} [params] */ query: (sql, params = []) => tx((q) => q(sql, params)) });
}

export async function closePool() { const p = pool; pool = null; if (p) await p.end().catch(() => {}); }
