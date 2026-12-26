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

// A second business, without a Google listing (D45): its page says where it is.
const HILL = (address = '"address":{"@type":"PostalAddress","streetAddress":"9 Hill Rd","addressLocality":"Lafayette","addressRegion":"LA"}') => `<!doctype html><html><head><title>Hillside Ryu — A Stronger You | Lafayette, LA</title>
  <script type="application/ld+json">{"@type":"SportsActivityLocation","name":"Hillside Ryu"${address ? `,${address}` : ''}}</script></head><body><h1>Different elements</h1><a href="trial.html">Book a Free Week →</a></body></html>`;
let hill = HILL(); let hillListed = false; let hillRank = false;
site = await fake(async (req) => (String(req.headers.host).startsWith('hillside.test') ? { type: 'text/html', body: hill } : { type: 'text/html', body: `<!doctype html><html><head><title>Riverside Karate | Martial arts in Springfield</title>
  <meta name="description" content="Karate classes for kids and adults in Springfield.">
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"SportsActivityLocation","name":"Riverside Karate","telephone":"(555) 201-3344",
  "address":{"addressLocality":"Springfield"}}</script></head>
  <body><h1>Karate in Springfield</h1><a href="/schedule">Class schedule</a><a href="/trial">Book a free trial class</a>
  <a href="https://facebook.com/riversidekarate">Facebook</a><a href="https://instagram.com/riversidekarate">Instagram</a>
  <a href="tel:5552013344">Call (555) 201-3344</a><p>Open Monday to Saturday.</p></body></html>` }));
const mine = (o = {}) => ({ id: PLACE_ID, displayName: { text: 'Hillside Ryu' }, websiteUri: 'https://www.hillside.test/', ...o });
places = await fake(async (req, body) => {
  if (req.url.startsWith('/v1/places:searchText')) {
    calls.search.push(body.textQuery); calls.bias = body.locationBias; calls.mask = req.headers['x-goog-fieldmask'];
    if (body.pageSize === 1) return { body: { places: [{ location: { latitude: 30.2, longitude: -92 } }] } };
    if (body.textQuery.startsWith('Hillside')) return { body: { places: [{ id: 'ChIJ_same_name_xxxx', websiteUri: 'https://hillside-ryu.example/' }, ...(hillListed ? [mine()] : [])] } };
    if (body.pageSize === 5) return { body: { places: [{ id: PLACE_ID, displayName: { text: 'Riverside Karate' }, formattedAddress: '1 Main St, Springfield', primaryType: 'martial_arts_school', types: ['martial_arts_school'] }] } };
    const others = [1, 2, 3].map((i) => ({ id: `ChIJ_other_${i}_xxxxx`, displayName: { text: `Other School ${i}` } }));
    return { body: { places: hillRank ? [others[0], mine()] : body.textQuery.includes('near') ? [...others, { id: PLACE_ID, displayName: { text: 'Riverside Karate' } }] : others } };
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
  const schema = body.output_config.format.schema;
  if (schema.properties.posts) {   // the social deep-dive: sort every post given, rate the ones asked for
    calls.social = (calls.social || 0) + 1;
    const text = body.messages[0].content;
    const ids = [...text.matchAll(/^#(\d+) · /gm)].map((m) => Number(m[1]));
    const rate = (/Rate these posts: ([\d, ]+)\./.exec(text) || ['', ''])[1].split(',').map((x) => Number(x.trim())).filter(Boolean);
    const cats = schema.properties.posts.items.properties.category.enum;
    const qk = schema.properties.posts.items.properties.ratings.required;
    return { body: { id: 'msg_s', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn',
      content: [{ type: 'text', text: JSON.stringify({ summary: 'A good mix of classes and invitations.', posts: ids.map((i, k) => ({ i, category: cats[k % cats.length], reason: 'Seen in the post.',
        ...(rate.includes(i) ? { ratings: Object.fromEntries(qk.map((x) => [x, 'good'])) } : {}) })) }) }],
      usage: { input_tokens: 2000, output_tokens: 600 } } };
  }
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
const { scorePresence } = await import('../../lib/logic/presence/score.js');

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

test('a website alone, with no Google listing: the local searches still run, near the address on its page (D45)', async () => {
  const at = `${site.base.replace('127.0.0.1', 'hillside.test')}/`;
  const scan = async () => { calls.search.length = 0; return presence.collectPresence({ website: at }, { site: SITE }); };
  const rank = (found) => scorePresence(found.facts, found.profile).checks.find((c) => c.key === 'maps_rank');

  const none = await scan();
  assert.equal(none.name, 'Hillside Ryu', 'its own name, not the page title');
  assert.equal(none.placeId, null, 'another business with a similar name is never taken for it');
  assert.equal(none.facts.google.state, 'not_found');
  assert.match(none.facts.google.why, /links to hillside\.test/);
  assert.deepEqual([none.facts.search.state, none.facts.search.by, none.facts.search.queries.length], ['read', 'website', 5]);
  assert.deepEqual(calls.search.slice(0, 2), ['Hillside Ryu Lafayette, LA', '9 Hill Rd, Lafayette, LA']);
  assert.deepEqual(calls.bias.circle.center, { latitude: 30.2, longitude: -92 }, 'searched near its own address');
  assert.match(calls.mask, /websiteUri/);
  assert.deepEqual([rank(none).state, rank(none).points], ['fail', 0]);
  assert.equal(scorePresence(none.facts, none.profile).checks.find((c) => c.key === 'key_action').state, 'pass', '"Book a Free Week" is a way to book');
  assert.equal(scorePresence(none.facts, none.profile).checks.find((c) => c.key === 'rating').state, 'unknown', 'no listing: its rating is not checked, not failed');

  hillRank = true;
  assert.deepEqual((await scan()).facts.search.queries.map((x) => x.rank), [2, 2, 2, 2, 2], 'found by its website');
  hillRank = false; hillListed = true;
  const listed = await scan();
  assert.deepEqual([listed.placeId, listed.facts.google.state, listed.facts.search.by], [PLACE_ID, 'read', undefined], 'the listing that links to the website is used');
  hillListed = false; hill = HILL('');
  const lost = await scan();
  assert.deepEqual([lost.facts.search.state, rank(lost).state], ['no_town', 'unknown'], 'no town on the page: not checked, never a miss');
  assert.match(rank(lost).detail, /which town/);
  hill = HILL();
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
    assert.equal(found.gathered.design.state, 'budget_small', 'a budget that could never pay for one is set too low, not used up');
    assert.equal(calls.ai, before);
  } finally { delete process.env.SXC_PRESENCE_AI_CENTS; }
  const month = `${new Date().toISOString().slice(0, 7)}-01`;
  const spent = (await q("insert into core.ai_usage (purpose, month, reserved_micros) values ('presence_design', $1, 25000000) returning id", [month]))[0].id;
  try { assert.equal((await presence.collectPresence({ placeId: PLACE_ID }, { site: SITE })).gathered.design.state, 'budget'); assert.equal(calls.ai, before); }
  finally { await q('update core.ai_usage set reserved_micros = 0 where id = $1', [spent]); }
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

/* ---------------- the social deep-dive (D14) ---------------- */

const day = (n) => new Date(Date.now() - n * 86_400_000);
const mdy = (d) => `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}/${d.getUTCFullYear()} 10:00`;
const exportCsv = (n, words = 'Open mat Saturday, bring a friend to class.') => ['Post ID,Publish time,Description,Post type,Reactions,Comments,Shares',
  ...Array.from({ length: n }, (_, k) => `${k + 1},${mdy(day(1 + k * 3))},"${words} #${k}",Photo,${10 + k},${k % 3},1`)].join('\n');

test('social: an export is read, sorted by the AI under the company\'s industry, scored and kept as a draft kickoff', async () => {
  const companyId = (await store.getScan(scanId)).scan.company_id;
  const before = calls.social || 0;
  const r = await call(`/api/presence/companies/${companyId}/social`, { method: 'POST', body: { csv: exportCsv(24), followers: '1,240' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(calls.social, before + 1);
  assert.equal(r.body.kind, 'kickoff');
  assert.equal(r.body.status, 'draft');
  assert.equal(r.body.profile, 'martial_arts');
  assert.equal(r.body.posts, 24);
  assert.equal(r.body.followers, 1240);
  assert.equal(r.body.ai.state, 'read');
  assert.equal(r.body.ai.counted, true);
  assert.ok(r.body.score > 0 && r.body.score <= 100, `score ${r.body.score}`);
  assert.ok(r.body.mix.some((m) => m.key === 'class_photo' && m.count > 0), 'the dojo\'s own categories');
  const kept = (await q('select posts from core.presence_social where id = $1', [r.body.id]))[0].posts;
  assert.ok(kept.every((p) => !('text' in p)), 'a post\'s words are not kept');
  const spend = (await q('select outcome from core.ai_usage where purpose = \'presence_social\''));
  assert.deepEqual(spend.map((x) => x.outcome), ['ok']);
  assert.equal((await q('select count(*)::int n from core.audit_log where action = \'presence.social\''))[0].n, 1);
  // It shows on the scan report.
  assert.equal((await call(`/api/presence/scans/${scanId}`)).body.social[0].id, r.body.id);
});

test('social: a second reading is a recheck compared with the kickoff; the feed shows only an approved one', async () => {
  const companyId = (await store.getScan(scanId)).scan.company_id;
  const feed = () => fetch(`${base}/feed/v1/presence/restful/t1`, { headers: { authorization: `Bearer ${'f'.repeat(40)}` } }).then((x) => x.json());
  const r = await call(`/api/presence/companies/${companyId}/social`, { method: 'POST', body: { csv: exportCsv(6), followers: '' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.kind, 'recheck');
  assert.ok(r.body.compare, 'compared with the kickoff');
  assert.equal(r.body.compare.delta, r.body.score - r.body.compare.kickoff_score);
  assert.equal(r.body.checks.find((c) => c.key === 'engagement_rate').state, 'unknown', 'no followers: not checked, never a miss');
  assert.equal((await feed()).social, null, 'a draft is never served');
  assert.equal((await call(`/api/presence/social/${r.body.id}/approve`, { method: 'POST', body: {} })).status, 200);
  assert.equal((await call(`/api/presence/social/${r.body.id}/approve`, { method: 'POST', body: {} })).body.code, 'SOCIAL_NOT_DRAFT');
  const f = await feed();
  assert.equal(f.social.id, r.body.id);
  assert.equal(f.social.score, r.body.score);
  assert.equal(f.social.compare, null, 'the kickoff isn\'t approved, so a tenant isn\'t shown a comparison with it');
  assert.ok(!('posts_list' in f.social) && typeof f.social.posts === 'number');
  assert.equal((await call(`/api/presence/social/${r.body.id}/withdraw`, { method: 'POST', body: { reason: 'Wrong page.' } })).status, 200);
  assert.equal((await feed()).social, null, 'withdrawn leaves the feed');
  const a = (await q('select detail from core.audit_log where action = \'presence.social_withdraw\''))[0].detail;
  assert.deepEqual(a, { from: { status: 'approved' }, to: { status: 'withdrawn', reason: 'Wrong page.' } });
});

test('social: a kickoff can stop before the marketing began: the days since are neither read nor counted as silence (D40)', async () => {
  const companyId = String((await q('insert into core.companies (name, industry) values ($1, $2) returning id', ['Stops Early', 'restaurant']))[0].id);
  const post = (body) => call(`/api/presence/companies/${companyId}/social`, { method: 'POST', body });
  const through = day(20).toISOString().slice(0, 10);
  // Posts every three days up to 21 days ago, then five of the marketing's own.
  const rows = [...Array.from({ length: 5 }, (_, k) => [2 + k * 3, 'After']), ...Array.from({ length: 20 }, (_, k) => [21 + k * 3, 'Before'])];
  const csv = (list) => ['Post ID,Publish time,Description,Post type,Reactions,Comments,Shares', ...list.map(([n, w], k) => `${k + 1},${mdy(day(n))},${w} post ${k},Photo,10,1,1`)].join('\n');
  const count = async () => (await q('select count(*)::int n from core.presence_social where company_id = $1', [companyId]))[0].n;

  assert.equal((await post({ csv: csv(rows), through: '2999-01-01' })).status, 400, 'not in the future');
  const missed = await post({ csv: csv(rows.slice(0, 5)), through });
  assert.equal(missed.status, 400);
  assert.match(missed.body.message, /None of the file's posts are in the 90 days up to .* Nothing was saved/);
  assert.equal(await count(), 0, 'a file for the wrong days never becomes the kickoff');

  const r = await post({ csv: csv(rows), followers: '500', through });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.kind, r.body.through_day, r.body.posts, r.body.columns.later], ['kickoff', through, 20, 5]);
  assert.match(r.body.checks.find((c) => c.key === 'longest_gap').detail, /Never more than 3 days/);
  assert.ok(r.body.best.every((b) => !/After/.test(b.text)), 'none of the marketing\'s own posts');

  const again = await post({ csv: csv(rows.slice(5)), followers: '500' });
  assert.equal(again.body.through_day, null);
  assert.match(again.body.checks.find((c) => c.key === 'longest_gap').detail, /21 days/, 'control: read up to today, the same posts end in a silence');
  assert.equal(again.body.compare.kickoff_through, through);
});

test('social: a kickoff with no score gives its place to the next reading; a scored one keeps it until withdrawn (D41)', async () => {
  const companyId = String((await q('insert into core.companies (name, industry) values ($1, $2) returning id', ['Second Try', 'restaurant']))[0].id);
  const post = (body) => call(`/api/presence/companies/${companyId}/social`, { method: 'POST', body: { csv: exportCsv(24), ...body } });
  process.env.SXC_PRESENCE_AI_CENTS = '25';
  let first;
  try { first = (await post({ followers: '' })).body; } finally { delete process.env.SXC_PRESENCE_AI_CENTS; }
  assert.deepEqual([first.kind, first.score, first.ai.state], ['kickoff', null, 'budget_small'], 'the control: too little to score');
  const second = (await post({ followers: '900' })).body;
  assert.equal(second.kind, 'kickoff');
  assert.ok(second.score > 0);
  const was = (await call(`/api/presence/social/${first.id}`)).body;
  assert.deepEqual([was.status, was.withdraw_reason], ['withdrawn', 'Replaced by a newer reading: it had no score.']);
  const third = (await post({ followers: '950' })).body;
  assert.deepEqual([third.kind, third.compare.kickoff_id], ['recheck', second.id], 'a scored kickoff keeps its place');
  assert.equal((await call(`/api/presence/social/${second.id}/withdraw`, { method: 'POST', body: { reason: 'Wrong days.' } })).status, 200);
  assert.equal((await call(`/api/presence/social/${third.id}`)).body.compare, null, 'nothing is compared with a withdrawn kickoff');
  assert.equal((await post({ followers: '900' })).body.kind, 'kickoff');
});

test('social: a file that isn\'t an export, a bad follower count, a missing company and an oversized body each say why', async () => {
  const companyId = (await store.getScan(scanId)).scan.company_id;
  const post = (id, body) => call(`/api/presence/companies/${id}/social`, { method: 'POST', body });
  assert.equal((await post(companyId, { csv: 'name,city\nA,B', followers: '' })).status, 400);
  assert.equal((await post(companyId, { csv: '', followers: '' })).status, 400);
  assert.equal((await post(companyId, { csv: exportCsv(3), followers: 'lots' })).status, 400);
  assert.equal((await post('999999', { csv: exportCsv(3), followers: '' })).status, 404);
  const big = await post(companyId, { csv: exportCsv(3) + '\n'.repeat(130_000), followers: '' });
  assert.equal(big.status, 400, 'over 120,000 characters is the operator\'s 400');
  assert.match(big.body.message, /larger than an export/);
  const huge = await post(companyId, { csv: 'x'.repeat(300_000), followers: '' });
  assert.equal(huge.status, 413);
  assert.equal(huge.body.code, 'TOO_LARGE');
  // Every other API route keeps its 32 kB limit.
  assert.equal((await call('/api/presence/scans', { method: 'POST', body: { website: 'x'.repeat(40_000) } })).status, 413);
});

test('social: the AI\'s budget, switched off and not configured are their own states; the posts are still scored', async () => {
  const companyId = (await store.getScan(scanId)).scan.company_id;
  const before = calls.social;
  process.env.SXC_PRESENCE_AI_CENTS = '0';
  try {
    const r = await call(`/api/presence/companies/${companyId}/social`, { method: 'POST', body: { csv: exportCsv(24), followers: '900' } });
    assert.equal(r.body.ai.state, 'budget_small');
    assert.equal(r.body.checks.find((c) => c.key === 'quality').state, 'unknown');
    assert.ok(r.body.score !== null, 'consistency and engagement still score');
  } finally { delete process.env.SXC_PRESENCE_AI_CENTS; }
  process.env.SXC_AI = 'off';
  try { assert.equal((await call(`/api/presence/companies/${companyId}/social`, { method: 'POST', body: { csv: exportCsv(5), followers: '' } })).body.ai.state, 'off'); }
  finally { delete process.env.SXC_AI; }
  assert.equal(calls.social, before, 'no call was made');
  const st = await call('/api/presence/status');
  assert.ok(st.body.socialSpentCents >= 1);
});

/* ---------------- monthly rescans (D15) ---------------- */

const rescans = await import('../../lib/presence-rescans.js');
const monitor = await import('../../lib/monitor.js');
const viaSite = (input, o) => presence.collectPresence(input, { ...o, site: SITE });

test('rescans: a company with a baseline is rescanned once a month the way its baseline was; a failure stays due', async () => {
  const now = new Date();
  const due = await store.rescansDue(now);
  assert.equal(due.length, 1);
  assert.equal(due[0].input.industry, 'martial_arts');
  const failed = await rescans.monthlyRescans({ now, collect: async () => { throw new Error('Google is down'); }, log: () => {} });
  assert.deepEqual([failed.due, failed.done, failed.failed.length], [1, 0, 1]);
  assert.equal((await store.rescansDue(now)).length, 1, 'still due');
  const ok = await rescans.monthlyRescans({ now, collect: viaSite, log: () => {} });
  assert.deepEqual([ok.due, ok.done, ok.approved], [1, 1, 0]);
  const m = (await q('select * from core.presence_scans where source = \'monthly\''));
  assert.equal(m.length, 1);
  assert.equal(m[0].status, 'draft', 'waits for an operator');
  assert.equal(await store.autoApprove(String(m[0].id)), false, 'not approved while the company hasn\'t chosen it');
  assert.equal(m[0].profile_key, 'martial_arts');
  assert.equal(m[0].industry_source, 'operator', 'pinned to the baseline\'s industry');
  assert.equal((await store.rescansDue(now)).length, 0, 'done for the month');
  const g = await call(`/api/presence/scans/${m[0].id}`);
  assert.ok(g.body.trend.points.some((p) => p.baseline) && g.body.trend.points.some((p) => p.id === String(m[0].id)));
  assert.ok(/^\d{4}-/.test(g.body.trend.next_rescan), 'next month');
  assert.equal(g.body.company.auto_approve_monthly, false);
});

test('rescans: auto-approve is the operator\'s choice per company; only a scored rescan is approved, and it is audited', async () => {
  const companyId = (await store.getScan(scanId)).scan.company_id;
  assert.equal((await call(`/api/presence/companies/${companyId}/auto-approve`, { method: 'PUT', body: { on: 'yes' } })).status, 400);
  assert.equal((await call(`/api/presence/companies/${companyId}/auto-approve`, { method: 'PUT', body: { on: true } })).status, 200);
  assert.deepEqual((await q('select detail from core.audit_log where action = \'presence.auto_approve\''))[0].detail, { from: { auto_approve_monthly: false }, to: { auto_approve_monthly: true } });
  await q('update core.presence_scans set created_at = created_at - interval \'40 days\' where source = \'monthly\'');
  const r = await rescans.monthlyRescans({ collect: viaSite, log: () => {} });
  assert.deepEqual([r.done, r.approved], [1, 1]);
  const latest = (await q('select * from core.presence_scans where source = \'monthly\' order by created_at desc limit 1'))[0];
  assert.equal(latest.status, 'approved');
  assert.equal(latest.approved_by, null, 'no operator');
  const a = (await q('select operator_id, detail from core.audit_log where action = \'presence.approve\' and operator_id is null'))[0];
  assert.equal(a.detail.to.by, 'auto_approve_monthly');
  // The feed's trend is approved scans only.
  const f = await fetch(`${base}/feed/v1/presence/restful/t1`, { headers: { authorization: `Bearer ${'f'.repeat(40)}` } }).then((x) => x.json());
  assert.equal(f.latest.id, String(latest.id));
  assert.ok(f.trend.length >= 1 && f.trend.every((p) => typeof p.score === 'number'));
  // A console scan is never auto-approved, whatever the setting.
  const found = await viaSite({ placeId: PLACE_ID }, {});
  const saved = await store.saveScan(found, { operatorId: opId });
  assert.equal(await store.autoApprove(String(saved.scan.id)), false);
});

test('rescans: the monitor runs them only in their hour, only with presence on', async () => {
  let ran = 0;
  const run = async () => { ran += 1; return { due: 0, done: 0, approved: 0, failed: [] }; };
  const hour = (h) => () => new Date(Date.UTC(2026, 11, 19, h, 5));
  assert.equal(await monitor.rescanTick({ now: hour(8), run }), null);
  assert.deepEqual(await monitor.rescanTick({ now: hour(rescans.RESCAN_HOUR_UTC), run }), { due: 0, done: 0, approved: 0, failed: [] });
  process.env.SXC_PRESENCE = 'off';
  try { assert.equal(await monitor.rescanTick({ now: hour(rescans.RESCAN_HOUR_UTC), run }), null); } finally { delete process.env.SXC_PRESENCE; }
  assert.equal(ran, 1);
});

test('the printed reports (D24): the one-pager and the kickoff in the seller\'s brand, read-only, each failure named', async () => {
  const scan = (await q(`select id, company_id from core.presence_scans where profile_key = 'martial_arts' and status <> 'withdrawn' order by id desc limit 1`))[0];
  assert.ok(scan, 'a school scan to print');
  const counts = async () => (await q(`select (select count(*) from core.presence_scans)::int s, (select count(*) from core.presence_social)::int so,
    (select count(*) from core.audit_log)::int a, (select count(*) from core.company_links)::int l, (select count(*) from core.ai_usage)::int ai`))[0];
  const before = await counts();
  for (const l of (await call(`/api/presence/scans/${scan.id}`)).body.links) await call(`/api/presence/links/${l.product_key}/${l.tenant_id}`, { method: 'DELETE', body: {} });
  const unlinked = await counts();

  const r = await call(`/api/presence/scans/${scan.id}/report`);
  assert.equal(r.status, 200);
  assert.equal(r.body.seller.key, 'tatamiway', 'a school with no link wears the platform that sells to schools');
  assert.equal(r.body.industry.people, 'families');
  assert.ok(r.body.strategy.length > 0 && r.body.strategy.length <= 4, 'TatamiWay answers some of a school\'s misses');
  assert.ok(r.body.strategy.every((p) => p.body.includes('TatamiWay') || !p.body.includes('{{')));
  assert.ok(!('presence' in r.body.seller), 'the brand carries no points');
  assert.equal(r.body.scan.search.queries.length, 5);
  assert.ok(r.body.scan.search.ahead.every((a) => Object.keys(a).join() === 'name'), 'who is ahead goes by name only, never a listing id');
  assert.ok(r.body.scan.checks.find((c) => c.key === 'design').items.length === 8, 'the design grade travels with its check');
  assert.ok(r.body.scan.fixes.length <= 5);
  assert.deepEqual(r.body.brands.map((b) => [b.key, b.helps]), [['simplexit', false], ['restful', false], ['tatamiway', true]]);

  const plain = await call(`/api/presence/scans/${scan.id}/report?brand=restful`);
  assert.equal(plain.body.seller.name, 'Restful');
  assert.deepEqual(plain.body.strategy, [], 'Restful has nothing written for a school: the section is left out, not filled in');
  assert.equal((await call(`/api/presence/scans/${scan.id}/report?brand=nope`)).body.code, 'VALIDATION');
  assert.equal((await call('/api/presence/scans/999999/report')).status, 404);

  const k = await call(`/api/presence/companies/${scan.company_id}/kickoff`);
  assert.equal(k.status, 200);
  assert.equal(k.body.seller.key, 'tatamiway');
  assert.ok(k.body.baseline, 'the Presence Score beside the social one');
  assert.ok(k.body.social && k.body.social.status !== 'withdrawn', 'the latest reading not withdrawn');
  assert.deepEqual(k.body.meta.parts.map((p) => p.key), ['consistency', 'engagement', 'mix', 'quality']);
  assert.ok(k.body.runs.every((x) => x.status !== 'withdrawn'));
  const lost = k.body.social.checks.filter((c) => c.state !== 'unknown' && c.points < c.max).map((c) => c.key);
  assert.ok(k.body.strategy.every((p) => p.lost > 0), 'a step answers a miss');
  if (lost.some((x) => ['per_week', 'longest_gap', 'shows_business'].includes(x))) assert.ok(k.body.strategy.length > 0);
  assert.deepEqual((await call(`/api/presence/companies/${scan.company_id}/kickoff?brand=simplexit`)).body.strategy, [], 'SimplexIT sells nothing itself');
  assert.equal((await call('/api/presence/companies/999999/kickoff')).body.code, 'NO_SUCH_COMPANY');
  assert.equal((await call('/api/presence/companies/abc/kickoff')).status, 404);
  assert.equal((await call(`/api/presence/companies/${scan.company_id}/kickoff?brand=ownhealth`)).body.code, 'VALIDATION', 'OwnHealth sells no Presence Score');

  // Linked to Restful, the business's report wears Restful's brand unless the operator picks another.
  assert.equal((await call(`/api/presence/links/restful/t9`, { method: 'PUT', body: { companyId: String(scan.company_id) } })).status, 200);
  assert.equal((await call(`/api/presence/scans/${scan.id}/report`)).body.seller.key, 'restful');
  assert.equal((await call(`/api/presence/scans/${scan.id}/report?brand=tatamiway`)).body.seller.key, 'tatamiway');
  await call('/api/presence/links/restful/t9', { method: 'DELETE', body: {} });

  // Reading a report writes nothing: no scan, reading, AI call or audit entry beyond the link changes above.
  const afterAll = await counts();
  assert.deepEqual([afterAll.s, afterAll.so, afterAll.ai], [before.s, before.so, before.ai]);
  assert.equal(afterAll.a, unlinked.a + 2, 'only the link and unlink are audited');

  // Signed out, neither report is served.
  const anon = await fetch(`${base}/api/presence/scans/${scan.id}/report`);
  assert.equal(anon.status, 401);
});

/* ---------------- baselines brought in from Restful, and the rescan schedule (D37) ---------------- */

test('import: Restful\'s baseline arrives with its own date, score and checks, once, linked, and as the baseline', async () => {
  assert.equal((await call('/api/presence/imports')).body.state, 'not_configured');
  const { platformDb, pg } = await import('./_db.js');
  const { restfulRow } = await import('../helpers/restful-row.js');
  const { row } = restfulRow();
  const { ownerUrl, readerUrl } = await platformDb('restful');
  const o = new pg.Client({ connectionString: ownerUrl }); await o.connect();
  const T1 = '00000000-0000-0000-0000-000000000001'; const T2 = '00000000-0000-0000-0000-000000000002';
  const at = new Date(Date.now() - 12 * 86_400_000);
  const add = (tenant, base, score, version = 3) => o.query(`insert into platform.presence_scans (tenant_id, is_baseline, created_at, place_id, name, website, rubric_version, score, checked_points, checks, facts)
    values ($1,$2,$3,'ChIJ_import_1','Harbor Street Kitchen','https://www.harborstreetkitchen.example/',$4,$5,$6,$7,$8)`, [tenant, base, at, version, score, row.checked_points, JSON.stringify(row.checks), JSON.stringify(row.facts)]);
  await add(T1, true, row.score); await add(T1, false, 12); await add(T2, true, row.score);
  process.env.SXC_READER_RESTFUL = readerUrl;
  try {
    const l = (await call('/api/presence/imports')).body;
    assert.deepEqual([l.state, l.baselines.map((b) => [b.tenant_id, b.score, b.scan_id, b.problem])], ['read', [[T1, row.score, null, null]]], 'baselines only, and never the showroom\'s invented one');
    assert.equal((await fetch(`${base}/api/presence/imports`)).status, 401);
    assert.equal((await call(`/api/presence/imports/${T2}`, { method: 'POST', body: {} })).body.code, 'NO_SUCH_BASELINE');

    // This business was already scanned here, later, and that scan was made its baseline.
    const later = await store.saveScan({ profile: (await import('../../lib/logic/presence/profiles.js')).PROFILES.restaurant, facts: { website: { state: 'none' } }, name: 'Harbor Street Kitchen (new)', website: 'https://harborstreetkitchen.example', placeId: 'ChIJ_import_1',
      industry: { source: 'operator', why: null, confidence: null } }, { operatorId: opId });
    await store.decideScan(String(later.scan.id), 'baseline', { operatorId: opId });
    const no = await call(`/api/presence/imports/${T1}`, { method: 'POST', body: {} });
    assert.deepEqual([no.status, no.body.code], [409, 'BASELINE_EXISTS']);
    assert.equal((await q('select count(*)::int n from core.presence_scans where source = \'import\''))[0].n, 0, 'nothing half saved');

    const yes = await call(`/api/presence/imports/${T1}`, { method: 'POST', body: { replace: true } });
    assert.equal(yes.status, 201);
    const s = yes.body.scan;
    assert.deepEqual([s.score, s.source, s.status, s.is_baseline, new Date(s.created_at).getTime(), String(s.company_id), s.company_name],
      [row.score, 'import', 'draft', true, at.getTime(), String(later.scan.company_id), 'Harbor Street Kitchen (new)']);
    assert.deepEqual(s.result.checks.map((c) => [c.state, c.points, c.detail]), row.checks.map((c) => [c.state, c.points, c.detail]));
    assert.deepEqual(yes.body.links.map((x) => [x.product_key, x.tenant_id]), [['restful', T1]]);
    assert.equal((await q('select is_baseline from core.presence_scans where id = $1', [later.scan.id]))[0].is_baseline, false, 'the other scan is kept');
    assert.equal((await call(`/api/presence/imports/${T1}`, { method: 'POST', body: { replace: true } })).body.code, 'ALREADY_IMPORTED');
    assert.equal((await call('/api/presence/imports')).body.baselines[0].scan_id, String(s.id));
    assert.equal((await q('select detail from core.audit_log where action = \'presence.import\''))[0].detail.to.score, row.score);
    assert.equal((await o.query('select count(*)::int n from platform.presence_scans')).rows[0].n, 3, 'Restful keeps its rows');
    assert.equal((await call(`/api/presence/scans/${s.id}/report`)).status, 200, 'it prints');

    // The schedule: this company's, audited, and what decides whether it is due.
    const cid = String(s.company_id);
    const due = async (now) => (await store.rescansDue(now)).some((c) => c.id === cid);
    const later40 = new Date(at.getTime() + 40 * 86_400_000);
    assert.equal(yes.body.company.rescan_every, 'monthly', 'as before, unless someone picks');
    assert.equal(await due(later40), true);
    assert.equal((await call(`/api/presence/companies/${cid}/schedule`, { method: 'PUT', body: { every: 'hourly' } })).status, 400);
    assert.equal((await call(`/api/presence/companies/${cid}/schedule`, { method: 'PUT', body: { every: 'off' } })).status, 200);
    assert.equal(await due(later40), false);
    assert.equal((await call(`/api/presence/scans/${s.id}`)).body.trend.next_rescan, null);
    await call(`/api/presence/companies/${cid}/schedule`, { method: 'PUT', body: { every: 'weekly' } });
    assert.equal(await due(new Date(at.getTime() + 7 * 86_400_000)), true, 'a week on');
    assert.deepEqual((await q('select detail from core.audit_log where action = \'presence.schedule\' order by id desc limit 1'))[0].detail, { from: { rescan_every: 'off' }, to: { rescan_every: 'weekly' } });

    // Before the owner runs the new setup script, the view isn't there: its own state, never "no baselines".
    await o.query('drop view simplexcore.presence_baselines');
    assert.equal((await call('/api/presence/imports')).body.state, 'needs_setup');
    assert.equal((await call(`/api/presence/imports/${T1}`, { method: 'POST', body: {} })).body.code, 'IMPORT_NEEDS_SETUP');
  } finally { delete process.env.SXC_READER_RESTFUL; await o.end(); }
});
