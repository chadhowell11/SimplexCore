// The whole app on a fresh database with the fake sign-in service: await startApp('name') in a db test.
// Fails loudly when there is no Postgres, rather than skipping.
import http from 'node:http';
import pg from 'pg';
import { startFakeAuth } from './fake-auth.js';

const ADMIN_URL = process.env.TEST_PG_ADMIN_URL || 'postgres://postgres@localhost:54330/postgres';
export const PASSWORD = 'a long test password';

async function freshDb(name) {
  const c = new pg.Client({ connectionString: ADMIN_URL });
  await c.connect().catch((e) => { throw new Error(`No test Postgres (run: bash scripts/dev-db.sh): ${e.message}`); });
  try { await c.query(`drop database if exists ${name} with (force)`); await c.query(`create database ${name}`); } finally { await c.end(); }
  const u = new URL(ADMIN_URL); u.pathname = `/${name}`;
  return u.toString();
}

export async function startApp(name, extra = {}) {
  const auth = await startFakeAuth(extra.auth);
  Object.assign(process.env, { EXC_DATABASE_URL: await freshDb(`exampleco_test_${name}`), EXC_BASE_DOMAIN: 'exampleco.test', EXC_SECRET: '0'.repeat(64),
    EXC_SUPABASE_URL: auth.url, EXC_SUPABASE_PUBLISHABLE_KEY: 'public', EXC_SUPABASE_SECRET_KEY: 'secret', ...extra.env });
  const { migrate } = await import('../../scripts/migrate.js');
  const db = await import('../../lib/db.js');
  try { await migrate({ log: () => {} }); } catch (e) { await db.closePool(); await auth.stop(); throw e; } // so a failure ends the run instead of hanging it
  const { tenants } = await import('../../lib/registry.js');
  const { createApp } = await import('../../app.js');
  const sql = db.platformQuery;

  /** A tenant with one person per role: owner@<slug>.test, manager@…, staff@… */
  async function tenant(slug, { status = 'live', features = { updates: true, own_domain: true } } = {}) {
    const id = (await sql('insert into platform.tenants (slug, name, status, features) values ($1, $2, $3, $4) returning id', [slug, `The ${slug}`, status, features])).rows[0].id;
    for (const role of ['owner', 'manager', 'staff']) {
      const u = auth.add(`${role}@${slug}.test`, PASSWORD);
      await sql('insert into public.memberships (tenant_id, user_id, email, name, role) values ($1, $2, $3, $4, $5)', [id, u.id, u.email, `${slug} ${role}`, role]);
    }
    await tenants().load();
    return id;
  }
  await tenants().load();
  const server = await new Promise((r) => { const s = createApp().listen(0, '127.0.0.1', () => r(s)); });
  const port = server.address().port;

  /** One request to a host. `cookie` is a string from signIn(). @returns {Promise<{ status: number, body: any, text: string, headers: any, cookie: string }>} */
  const request = (host, method, path, { body, cookie, headers = {} } = {}) => new Promise((resolve, reject) => {
    const data = body === undefined ? (method === 'GET' ? null : '{}') : typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request({ port, host: '127.0.0.1', method, path, headers: { host, ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), ...(cookie ? { cookie } : {}), ...headers } }, (res) => {
      let text = '';
      res.setEncoding('utf8').on('data', (c) => { text += c; }).on('end', () => {
        let json = null; try { json = JSON.parse(text); } catch { /* a page */ }
        resolve({ status: res.statusCode, body: json, text, headers: res.headers, cookie: (res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ') });
      });
    });
    req.on('error', reject).end(data || undefined);
  });
  const hostOf = (slug) => `${slug}.exampleco.test`;
  const signIn = async (host, email, password = PASSWORD) => (await request(host, 'POST', '/api/auth/login', { body: { email, password } })).cookie;
  /** as('north', 'owner') signs in and returns (method, path, body) => response. */
  const as = async (slug, role) => { const cookie = await signIn(hostOf(slug), `${role}@${slug}.test`); return (method, path, body) => request(hostOf(slug), method, path, { body, cookie }); };
  const asAdmin = async (email = 'boss@exampleco.test') => {
    const u = auth.users.get(email) || auth.add(email, PASSWORD);
    await sql('insert into platform.platform_admins (user_id, email) values ($1, $2) on conflict do nothing', [u.id, email]);
    const cookie = await signIn('console.exampleco.test', email);
    return (method, path, body) => request('console.exampleco.test', method, path, { body, cookie });
  };
  return { auth, sql, db, tenant, request, hostOf, signIn, as, asAdmin, port, stop: async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); tenants().stop(); await db.closePool(); await auth.stop(); } };
}
