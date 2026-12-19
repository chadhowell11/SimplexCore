import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeHost, checkSlug, buildRegistry, resolveHost, redirectFor, indexable, createRegistry, tenantMiddleware,
  RESERVED_SLUGS, isSchemaCacheMiss,
} from '../index.js';

const rows = () => ({
  tenants: [
    { id: 't1', slug: 'carsons', status: 'live', name: 'Carsons' },
    { id: 't2', slug: 'tiger', status: 'draft', name: 'Tiger Dojo' },
    { id: 't3', slug: 'gone', status: 'archived', name: 'Gone' },
  ],
  domains: [
    { tenant_id: 't1', host: 'carsons.example', is_primary: true, verified_at: '2026-01-01' },
    { tenant_id: 't1', host: 'www.carsons.example', verified_at: '2026-01-01' },
    { tenant_id: 't2', host: 'tigerdojo.example', is_primary: true, verified_at: null },
  ],
  slugRedirects: [
    { tenant_id: 't1', old_slug: 'carson', expires_at: '2027-01-01' },
    { tenant_id: 't2', old_slug: 'oldtiger', expires_at: '2020-01-01' },
  ],
});
const opts = { base: 'plat.test', platformHosts: ['plat.onrender.com'] };
const NOW = new Date('2026-12-19T00:00:00Z');

test('normalizeHost: port, case, trailing dot, IPv6, a forwarded list', () => {
  assert.equal(normalizeHost('Carsons.Example:443'), 'carsons.example');
  assert.equal(normalizeHost('carsons.example.'), 'carsons.example');
  assert.equal(normalizeHost('[::1]:3000'), '::1');
  assert.equal(normalizeHost('a.example, b.example'), 'a.example');
  assert.equal(normalizeHost(undefined), '');
});

test('checkSlug: shape, length and the reserved list (the union of all three platforms)', () => {
  assert.deepEqual(checkSlug('tiger-dojo'), { ok: true });
  for (const bad of ['ab', '-tiger', 'tiger-', 'Tiger', 'ti_ger', 'x'.repeat(41)]) assert.equal(checkSlug(bad).ok, false, bad);
  assert.equal(checkSlug('console').ok, false);
  for (const r of ['try', 'signup', 'stripe', 'status', 'console']) assert.ok(RESERVED_SLUGS.includes(r), r);
  assert.equal(checkSlug('a', { min: 1 }).ok, true, 'TatamiWay allows one letter');
});

test('buildRegistry: primary, canonical and pending hosts', () => {
  const s = buildRegistry(rows(), opts);
  const c = s.bySlug.get('carsons'), t = s.bySlug.get('tiger');
  assert.equal(c.primaryHost, 'carsons.example');
  assert.equal(c.canonicalHost, 'carsons.example');
  assert.deepEqual(c.hosts, ['carsons.example', 'www.carsons.example']);
  assert.equal(t.primaryHost, 'tiger.plat.test', 'an unverified primary: links use the instant address');
  assert.equal(t.pendingHost, 'tigerdojo.example');
  assert.equal(t.canonicalHost, null);
  assert.equal(s.byHost.get('tigerdojo.example').id, 't2', 'an unverified domain still serves once DNS arrives');
});

test('buildRegistry: a primary whose last check failed is not canonical (no redirect to an address that may not answer)', () => {
  const r = rows(); r.domains[0].last_check_error = 'timeout';
  assert.equal(buildRegistry(r, opts).bySlug.get('carsons').canonicalHost, null);
});

test('buildRegistry refuses a copy with a doubly claimed host, an orphan domain or a platform host', () => {
  const dup = rows(); dup.domains.push({ tenant_id: 't2', host: 'CARSONS.example', verified_at: 'x' });
  assert.throws(() => buildRegistry(dup, opts), /claimed by both/);
  const orphan = rows(); orphan.domains.push({ tenant_id: 'nope', host: 'x.example' });
  assert.throws(() => buildRegistry(orphan, opts), /isn't in the tenant list/);
  const plat = rows(); plat.domains.push({ tenant_id: 't2', host: 'plat.onrender.com' });
  assert.throws(() => buildRegistry(plat, opts), /platform's own/);
});

test('resolveHost: console, platform, own host, instant, local, old slug, expired, unknown', () => {
  const s = buildRegistry(rows(), opts);
  const r = (h) => resolveHost(s, h, { ...opts, now: NOW });
  assert.equal(r('console.plat.test').kind, 'console');
  assert.equal(r('plat.test').kind, 'platform');
  assert.equal(r('www.plat.test').kind, 'platform');
  assert.equal(r('plat.onrender.com').kind, 'platform');
  assert.deepEqual([r('www.carsons.example').kind, r('www.carsons.example').via], ['tenant', 'host']);
  assert.deepEqual([r('tiger.plat.test').kind, r('tiger.plat.test').via], ['tenant', 'instant']);
  assert.deepEqual([r('tiger.localhost:3000').kind, r('tiger.localhost:3000').via], ['tenant', 'local']);
  assert.equal(r('carson.plat.test').kind, 'old_slug');
  assert.equal(r('oldtiger.plat.test').kind, 'unknown', 'an expired redirect answers nothing');
  assert.equal(r('a.b.plat.test').kind, 'unknown', 'one label only');
  assert.equal(r('stranger.example').kind, 'unknown');
  assert.equal(r('').kind, 'unknown');
});

test('a current slug always wins over an old one', () => {
  const x = rows(); x.slugRedirects.push({ tenant_id: 't1', old_slug: 'tiger', expires_at: '2027-01-01' });
  const s = buildRegistry(x, opts);
  assert.equal(resolveHost(s, 'tiger.plat.test', { ...opts, now: NOW }).tenant.id, 't2');
});

test('redirectFor: old slug 302, instant to own 301, alias to canonical 301; path kept; never for APIs, health or POST', () => {
  const s = buildRegistry(rows(), opts);
  const m = (h) => resolveHost(s, h, { ...opts, now: NOW });
  const go = (h, url = '/menu?x=1', method = 'GET') => redirectFor(m(h), { method, url, requestHost: h });
  assert.deepEqual(go('carson.plat.test'), { status: 302, location: 'https://carsons.example/menu?x=1' });
  assert.deepEqual(go('carsons.plat.test'), { status: 301, location: 'https://carsons.example/menu?x=1' });
  assert.deepEqual(go('www.carsons.example'), { status: 301, location: 'https://carsons.example/menu?x=1' });
  assert.equal(go('carsons.example'), null, 'already canonical');
  assert.equal(go('tiger.plat.test'), null, 'no verified own address yet: the instant one serves');
  assert.equal(go('www.carsons.example', '/api/menu'), null);
  assert.equal(go('www.carsons.example', '/healthz'), null);
  assert.equal(go('www.carsons.example', '/.well-known/x'), null);
  assert.equal(go('www.carsons.example', '/menu', 'POST'), null);
  assert.equal(redirectFor(m('www.carsons.example'), { method: 'GET', url: '/t/a.css', requestHost: 'www.carsons.example', keep: /^\/t\// }), null);
  const local = redirectFor(m('carson.plat.test'), { method: 'GET', url: '/', requestHost: 'carson.plat.test' });
  assert.equal(local.location, 'https://carsons.example/');
});

test('indexable: live and on its own host only', () => {
  const s = buildRegistry(rows(), opts);
  assert.equal(indexable(s.bySlug.get('carsons'), 'carsons.example'), true);
  assert.equal(indexable(s.bySlug.get('carsons'), 'carsons.plat.test'), false);
  assert.equal(indexable(s.bySlug.get('tiger'), 'tigerdojo.example'), false);
});

test('createRegistry: boot retries, then refuses to start; a failed refresh keeps the last good copy', async () => {
  let calls = 0; const logs = [];
  const failing = createRegistry({ ...opts, loadRows: async () => { calls++; throw new Error('down'); }, bootTries: 3, sleep: async () => {}, log: (m) => logs.push(m), refreshMs: 0 });
  await assert.rejects(failing.start(), /couldn't read the tenants: down/);
  assert.equal(calls, 3);
  assert.equal(failing.resolve('carsons.example').kind, 'unknown', 'nothing loaded: nothing resolves');

  let fail = false;
  const reg = createRegistry({ ...opts, loadRows: async () => { if (fail) throw new Error('blip'); return rows(); }, refreshMs: 0, log: () => {} });
  await reg.start();
  assert.equal(reg.resolve('carsons.example').tenant.id, 't1');
  fail = true;
  assert.equal(await reg.refresh(), false);
  assert.equal(reg.resolve('carsons.example').tenant.id, 't1', 'still serving the last good copy');
  assert.equal(reg.status().last_error, 'blip');
  const bad = rows(); bad.domains.push({ tenant_id: 't2', host: 'carsons.example', verified_at: 'x' });
  const reg2 = createRegistry({ ...opts, loadRows: async () => bad, refreshMs: 0, log: () => {} });
  await assert.rejects(reg2.start(), /claimed by both/);
});

test('createRegistry: only a retryable boot error is retried (a schema-cache miss, Restful D239)', async () => {
  let n = 0;
  const reg = createRegistry({ ...opts, loadRows: async () => { n++; throw new Error('PGRST205 not in schema cache'); }, retryable: isSchemaCacheMiss, bootTries: 4, sleep: async () => {}, log: () => {}, refreshMs: 0 });
  await assert.rejects(reg.start());
  assert.equal(n, 4);
  n = 0;
  const reg2 = createRegistry({ ...opts, loadRows: async () => { n++; throw new Error('permission denied'); }, retryable: isSchemaCacheMiss, bootTries: 4, sleep: async () => {}, log: () => {}, refreshMs: 0 });
  await assert.rejects(reg2.start());
  assert.equal(n, 1);
});

function fakeRes() {
  const r = { headers: {}, redirected: null, set(k, v) { this.headers[k] = v; return this; }, vary() {}, redirect(s, l) { this.redirected = [s, l]; } };
  return r;
}

test('tenantMiddleware: sets req.tenant, redirects, 404s an archived tenant, and leaves unknown hosts to the routes', async () => {
  const reg = createRegistry({ ...opts, loadRows: async () => rows(), refreshMs: 0 });
  await reg.start();
  const run = (host, o = {}, url = '/') => {
    const req = { headers: { host }, method: 'GET', originalUrl: url };
    const res = fakeRes(); let err = 'not called';
    tenantMiddleware({ registry: reg, attach: (t) => ({ ...t, attached: true }), ...o })(req, res, (e) => { err = e; });
    return { req, res, err };
  };
  const ok = run('carsons.example');
  assert.equal(ok.req.tenant.attached, true);
  assert.equal(ok.err, undefined);
  const red = run('carson.plat.test', {}, '/x');
  assert.deepEqual(red.res.redirected, [302, 'https://carsons.example/x']);
  assert.equal(red.res.headers['Cache-Control'], 'no-store');
  const s = buildRegistry(rows(), opts);
  reg.__set({ ...rows(), domains: [...rows().domains, { tenant_id: 't3', host: 'gone.example', verified_at: 'x' }] });
  assert.equal(run('gone.example').err.status, 404);
  assert.ok(s);
  const unk = run('stranger.example');
  assert.equal(unk.req.tenant, null);
  assert.equal(unk.err, undefined);
  assert.equal(run('stranger.example', { unknown: 'not_found' }).err.status, 404);
});
