// Each platform's setup script, run against a copy of that platform's tables: the reader sees the three views and
// nothing else, can't write, and the views say what the console expects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { platformDb, runSql, pg } from './_db.js';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SETUP = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'setup');

async function asReader(url, fn) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}

for (const key of ['restful', 'tatamiway', 'morphsight']) {
  test(`${key}: the reader reads the three views`, async () => {
    const { readerUrl, ownerUrl } = await platformDb(key);
    await runSql(ownerUrl, [join(SETUP, `${key}.sql`)]); // safe to run twice
    await asReader(readerUrl, async (c) => {
      const t = (await c.query('select * from simplexcore.tenants')).rows;
      assert.ok(t.length >= 1);
      assert.deepEqual(Object.keys(t[0]).sort(), ['created_at', 'name', 'plan', 'slug', 'status', 'tenant_id']);
      const d = (await c.query('select * from simplexcore.domains')).rows;
      assert.ok(d.length >= 2);
      for (const r of d) assert.ok(['pending_dns', 'pending_tls', 'active', 'degraded', 'failed'].includes(r.state), `${r.host}: ${r.state}`);
      const a = (await c.query('select * from simplexcore.activity')).rows[0];
      assert.deepEqual({ ...a }, { users_total: 4, active_1d: 1, active_7d: 2, active_30d: 3, new_30d: 2 }, 'the deleted account is not counted');
    });
  });

  test(`${key}: the reader can't read the platform's own tables or write anything`, async () => {
    const { readerUrl, ownerUrl } = await platformDb(key);
    const table0 = key === 'morphsight' ? 'public.tenants' : 'platform.tenants';
    await asReader(ownerUrl, async (c) => assert.ok((await c.query(`select * from ${table0}`)).rows.length >= 1, 'control: the owner can read it'));
    await asReader(readerUrl, async (c) => {
      const table = key === 'morphsight' ? 'public.tenants' : 'platform.tenants';
      await assert.rejects(c.query(`select * from ${table}`), /permission denied/);
      await assert.rejects(c.query('select email from auth.users'), /permission denied/);
      await assert.rejects(c.query('create table simplexcore.x (a int)'), /read-only transaction|permission denied/);
    });
  });
}

test('restful: a domain that was verified stays active through a failing re-check; unverified is awaiting DNS', async () => {
  const { readerUrl, ownerUrl } = await platformDb('restful');
  const o = new pg.Client({ connectionString: ownerUrl }); await o.connect();
  await o.query(`update platform.tenant_domains set last_check_error = 'timed out' where host = 'carsons.restful.menu'`); await o.end();
  await asReader(readerUrl, async (c) => {
    const d = Object.fromEntries((await c.query('select host, state from simplexcore.domains')).rows.map((r) => [r.host, r.state]));
    assert.deepEqual(d, { 'carsons.restful.menu': 'active', 'carsonstable.com': 'pending_dns' });
  });
});

test('tatamiway: Render\'s word maps to pending TLS and degraded', async () => {
  const { readerUrl } = await platformDb('tatamiway');
  await asReader(readerUrl, async (c) => {
    const d = Object.fromEntries((await c.query('select host, state from simplexcore.domains')).rows.map((r) => [r.host, r.state]));
    assert.deepEqual(d, { 'vfa.tatamiway.com': 'active', 'valleyfightingarts.com': 'pending_tls', 'old.example.com': 'degraded' });
  });
});
