// The Presence Score end to end (D11): a scan against local fakes of Google Places, PageSpeed, a business's website and
// the model; saved as a draft; approved; read by a platform through its feed only when approved and linked; Google's
// details dropped after 30 days; the design budget holds. Nothing here reaches the internet.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import sharp from 'sharp';
import { freshDb } from './_db.js';

/** A local server answering with `handler`. */
async function fake(handler) {
  const s = createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const out = await handler(req, body ? JSON.parse(body) : null);
    res.writeHead(out.status || 200, { 'content-type': out.type || 'application/json', ...(out.headers || {}) });
    res.end(typeof out.body === 'string' ? out.body : JSON.stringify(out.body));
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { server: s, base: `http://127.0.0.1:${/** @type {any} */ (s.address()).port}` };
}

const PLACE_ID = 'ChIJ_test_dojo_123';
const calls = { places: 0, search: [], speed: 0, ai: 0 };
let site, places, speed, ai;
const png = `data:image/png;base64,${(await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#335' } }).png().toBuffer()).toString('base64')}`;

const coreUrl = await freshDb('sxc_test_presence');
process.env.SXC_DATABASE_URL = coreUrl;
process.env.SXC_TOTP_KEY = randomBytes(32).toString('hex');

site = await fake(async () => ({ type: 'text/html', body: `<!doctype html><html><head><title>Riverside Karate | Martial arts in Springfield</title>
  <meta name="description" content="Karate classes for kids and adults in Springfield.">
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"SportsActivityLocation","name":"Riverside Karate","telephone":"(555) 201-3344",
  "address":{"addressLocality":"Springfield"}}</script></head>
  <body><h1>Karate in Springfield</h1><a href="/schedule">Class schedule</a><a href="/trial">Book a free trial class</a>
  <a href="https://facebook.com/riversidekarate">Facebook</a><a href="https://instagram.com/riversidekarate">Instagram</a>
  <a href="tel:5552013344">Call (555) 201-3344</a><p>Open Monday to Saturday.</p></body></html>` }));
places = await fake(async (req, body) => {
  if (req.url.startsWith('/v1/places:searchText')) {
    calls.search.push(body.textQuery);
    if (body.pageSize === 5) return { body: { places: [{ id: PLACE_ID, displayName: { text: 'Riverside Karate' }, formattedAddress: '1 Main St, Springfield', primaryType: 'martial_arts_school', types: ['martial_arts_school'] }] } };
    const others = [1, 2, 3].map((i) => ({ id: `ChIJ_other_${i}_xxxxx`, displayName: { text: `Other School ${i}` } }));
    return { body: { places: body.textQuery.includes('near') ? [...others, { id: PLACE_ID, displayName: { text: 'Riverside Karate' } }] : others } };
  }
  calls.places += 1;
  return { body: {
    id: PLACE_ID, displayName: { text: 'Riverside Karate' }, formattedAddress: '1 Main St, Springfield', primaryType: 'martial_arts_school', types: ['martial_arts_school', 'point_of_interest'],
    primaryTypeDisplayName: { text: 'Martial arts school' }, rating: 4.8, userRatingCount: 64, websiteUri: `${site.base.replace('127.0.0.1', 'riverside-karate.test')}/`, nationalPhoneNumber: '(555) 201-3344',
    regularOpeningHours: { weekdayDescriptions: ['Monday: 4–9 PM'] }, photos: new Array(12).fill({}), location: { latitude: 40, longitude: -89 },
    addressComponents: [{ longText: 'Springfield', types: ['locality'] }], reviews: [{ publishTime: new Date(Date.now() - 5 * 86_400_000).toISOString() }],
  } };
});
speed = await fake(async (req) => {
  calls.speed += 1;
  const mobile = req.url.includes('strategy=mobile');
  return { body: { lighthouseResult: { categories: { performance: { score: mobile ? 0.62 : 0.9 }, accessibility: { score: 0.91 } },
    audits: { 'cumulative-layout-shift': { numericValue: 0.02 }, 'final-screenshot': { details: { data: png } } }, fullPageScreenshot: { screenshot: { data: png } } } } };
});
ai = await fake(async (_req, body) => {
  calls.ai += 1;
  const keys = body.output_config.format.schema.properties.items.items.properties.key.enum;
  return { body: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn',
    content: [{ type: 'text', text: JSON.stringify({ summary: 'A clean, current site.', items: keys.map((k) => ({ key: k, rating: k === 'hero' ? 'fair' : 'good', reason: 'Seen in the screenshot.' })) }) }],
    usage: { input_tokens: 3000, output_tokens: 400 } } };
});
process.env.SXC_GOOGLE_KEY = 'test-google-key';
process.env.SXC_AI_KEY = 'test-ai-key';
process.env.SXC_TEST_PLACES_BASE = places.base;
process.env.SXC_TEST_SPEED_BASE = speed.base;
process.env.SXC_TEST_AI_BASE = ai.base;
process.env.SXC_FEED_KEY_RESTFUL = 'f'.repeat(40);

const { migrate } = await import('../../scripts/migrate.js');
const { corePool, closePools } = await import('../../lib/db.js');
const { createApp } = await import('../../app.js');
const { hashPassword } = await import('../../lib/auth/password.js');
const { codeAt, stepOf } = await import('../../lib/auth/totp.js');
const presence = await import('../../lib/presence.js');
const store = await import('../../lib/presence-store.js');

const q = (sql, p) => corePool().query(sql, p).then((r) => r.rows);
let server, base, call, opId;
// The business's site answers at a made-up name that the stub resolver points at this machine.
const SITE = { allowPrivate: true, ports: true, resolve: (_h, _o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]) };
const siteAt = () => site.base.replace('127.0.0.1', 'riverside-karate.test');

function jar() {
  let cookie = '';
  return async (path, { method = 'GET', body, headers = {} } = {}) => {
    const r = await fetch(`${base}${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => null) };
  };
}

before(async () => {
  await migrate({ log: () => {} });
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  opId = (await q('insert into core.operators (email, name, password_hash) values ($1, $2, $3) returning id', ['p@example.com', 'P', await hashPassword('a long test password')]))[0].id;
  call = jar();
  const first = await call('/api/auth/login', { method: 'POST', body: { email: 'p@example.com', password: 'a long test password' } });
  assert.equal((await call('/api/auth/code', { method: 'POST', body: { code: codeAt(first.body.secret, stepOf(new Date())) } })).status, 200);
});
after(async () => { server?.close(); for (const f of [site, places, speed, ai]) f.server.close(); await closePools(); });

let scanId;

test('a scan detects the industry, reads every source and is saved as a draft', async () => {
  const found = await presence.collectPresence({ placeId: PLACE_ID }, { site: SITE });
  assert.equal(found.industry.key, 'martial_arts');
  assert.equal(found.industry.source, 'detected');
  assert.equal(found.industry.confidence, 'high');
  assert.deepEqual([found.gathered.google.state, found.facts.website.state, found.gathered.speed.state, found.gathered.search.state, found.gathered.design.state],
    ['read', 'read', 'read', 'read', 'read']);
  assert.equal(found.gathered.search.queries.length, 5);
  assert.ok(calls.search.every((s) => /school|karate|martial|class/i.test(s)), `searches are a school's: ${calls.search.join(' | ')}`);
  assert.equal(calls.ai, 1);
  const saved = await store.saveScan(found, { operatorId: opId });
  scanId = saved.scan.id;
  assert.equal(saved.scan.status, 'draft');
  assert.equal(saved.scan.profile_key, 'martial_arts');
  assert.ok(saved.scan.score > 0 && saved.scan.score <= 100, `score ${saved.scan.score}`);
  assert.equal(saved.rubric.profile, 'martial_arts');
  const spend = (await q('select * from core.ai_usage'))[0];
  assert.equal(spend.outcome, 'ok');
  assert.ok(Number(spend.cost_micros) > 0 && Number(spend.cost_micros) < Number(spend.reserved_micros));
  const a = (await q(`select detail from core.audit_log where action = 'presence.scan'`))[0].detail;
  assert.equal(a.to.industry, 'martial_arts');
});

test('the operator\'s industry wins over detection; the same listing is the same company', async () => {
  const found = await presence.collectPresence({ placeId: PLACE_ID, industry: 'general' }, { site: SITE });
  assert.deepEqual([found.industry.key, found.industry.source], ['general', 'operator']);
  const saved = await store.saveScan(found, { operatorId: opId });
  assert.equal(saved.scan.company_id, (await store.getScan(scanId)).scan.company_id);
  assert.equal((await q('select count(*)::int n from core.companies'))[0].n, 1);
});

test('a source that fails is a state with why, never empty; Google not configured is its own state', async () => {
  const key = process.env.SXC_GOOGLE_KEY;
  delete process.env.SXC_GOOGLE_KEY;
  try {
    const found = await presence.collectPresence({ website: `${siteAt()}/` }, { site: SITE });
    assert.equal(found.gathered.google.state, 'not_configured');
    assert.equal(found.facts.website.state, 'read');
    assert.equal(found.industry.key, 'martial_arts', 'detected from the page alone');
    assert.equal(found.industry.confidence, 'medium');
  } finally { process.env.SXC_GOOGLE_KEY = key; }
  const dead = await presence.collectPresence({ website: 'http://dead-site.test:9/' }, { site: SITE });
  assert.equal(dead.facts.website.state, 'unreachable');
  assert.ok(dead.facts.website.why);
});

test('API: draft is not in the feed; approve; link; the feed serves only approved scans to the right key', async () => {
  const feed = (path, key) => fetch(`${base}/feed/v1/presence/${path}`, { headers: key ? { authorization: `Bearer ${key}` } : {} }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const good = 'f'.repeat(40);
  const s = await call(`/api/presence/scans/${scanId}`);
  assert.equal(s.status, 200);
  const companyId = s.body.scan.company_id;

  assert.equal((await feed('tatamiway/t1', good)).body.code, 'FEED_OFF', 'no key set for that platform: the feed is off');
  assert.equal((await feed('restful/t1', 'x'.repeat(40))).status, 401);
  assert.equal((await feed('restful/t1')).status, 401);
  assert.equal((await feed('restful/t1', good)).body.code, 'NOT_LINKED');

  assert.equal((await call('/api/presence/links/ownhealth/t1', { method: 'PUT', body: { companyId } })).body.code, 'PRODUCT_HEALTH_ONLY');
  assert.equal((await call('/api/presence/links/restful/t1', { method: 'PUT', body: { companyId } })).status, 200);
  const none = await feed('restful/t1', good);
  assert.equal(none.status, 200);
  assert.equal(none.body.latest, null, 'a draft is never served');

  assert.equal((await call(`/api/presence/scans/${scanId}/withdraw`, { method: 'POST', body: { reason: '' } })).status, 400);
  const ap = await call(`/api/presence/scans/${scanId}/approve`, { method: 'POST', body: {} });
  assert.equal(ap.status, 200);
  assert.equal(ap.body.scan.status, 'approved');
  assert.equal((await call(`/api/presence/scans/${scanId}/approve`, { method: 'POST', body: {} })).body.code, 'SCAN_NOT_DRAFT');
  const served = await feed('restful/t1', good);
  assert.equal(served.body.latest.id, String(scanId));
  assert.equal(served.body.latest.score, ap.body.scan.score);
  assert.ok(!('facts' in served.body.latest), 'the feed carries the result, not the raw facts');

  assert.equal((await call(`/api/presence/scans/${scanId}/withdraw`, { method: 'POST', body: { reason: 'Scored the wrong branch.' } })).status, 200);
  assert.equal((await feed('restful/t1', good)).body.latest, null, 'a withdrawn scan leaves the feed');
  const a = (await q(`select detail from core.audit_log where action = 'presence.withdraw'`))[0].detail;
  assert.deepEqual(a, { from: { status: 'approved', is_baseline: false }, to: { status: 'withdrawn', is_baseline: false, reason: 'Scored the wrong branch.' } });
});

test('API: validation, unknown industry, and scans switched off', async () => {
  assert.equal((await call('/api/presence/scans', { method: 'POST', body: {} })).status, 400);
  assert.equal((await call('/api/presence/scans', { method: 'POST', body: { website: 'x.com', industry: 'zoo' } })).status, 400);
  assert.equal((await call('/api/presence/scans', { method: 'POST', body: { placeId: 'bad id!' } })).status, 400);
  assert.equal((await call('/api/presence/scans/abc')).status, 404);
  assert.equal((await jar()('/api/presence/scans')).status, 401);
  const st = await call('/api/presence/status');
  assert.equal(st.body.google, true);
  assert.deepEqual(st.body.industries.map((i) => i.key), ['restaurant', 'martial_arts', 'general']);
  process.env.SXC_PRESENCE = 'off';
  try { assert.equal((await call('/api/presence/scans', { method: 'POST', body: { website: 'x.com' } })).body.code, 'PRESENCE_OFF'); }
  finally { delete process.env.SXC_PRESENCE; }
});

test('the design budget holds: a used-up month is its own state and no call is made', async () => {
  process.env.SXC_PRESENCE_AI_CENTS = '0';
  const before = calls.ai;
  try {
    const found = await presence.collectPresence({ placeId: PLACE_ID }, { site: SITE });
    assert.equal(found.gathered.design.state, 'budget');
    assert.equal(calls.ai, before);
  } finally { delete process.env.SXC_PRESENCE_AI_CENTS; }
});

test('baseline and comparison; Google\'s details are dropped after 30 days, the score stays', async () => {
  const found = await presence.collectPresence({ placeId: PLACE_ID }, { site: SITE });
  const later = await store.saveScan(found, { operatorId: opId });
  const first = (await store.listScans({})).find((r) => r.profile_key === 'martial_arts' && r.status === 'withdrawn');
  assert.ok(first);
  assert.equal((await call(`/api/presence/scans/${first.id}/baseline`, { method: 'POST', body: {} })).body.code, 'SCAN_WITHDRAWN');
  const b = await call(`/api/presence/scans/${later.scan.id}/baseline`, { method: 'POST', body: {} });
  assert.equal(b.status, 200);
  assert.equal(b.body.scan.is_baseline, true);

  await q(`update core.presence_scans set created_at = now() - interval '31 days' where id = $1`, [later.scan.id]);
  const score = later.scan.score;
  assert.ok(await store.pruneGoogleDetails() >= 1);
  const after = (await store.getScan(later.scan.id)).scan;
  assert.ok(after.google_pruned_at);
  assert.equal(after.score, score);
  assert.deepEqual(Object.keys(after.facts.google.place), ['id']);
  assert.ok(after.result.checks.filter((c) => c.source === 'google' && c.state !== 'unknown').every((c) => /removed after 30 days/.test(c.detail)));
  assert.equal(await store.pruneGoogleDetails(), 0, 'once only');
});
