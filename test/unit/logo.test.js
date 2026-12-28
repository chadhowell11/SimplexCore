// Tenants' logos (D42): which picture is chosen, how it becomes a tile, and what is said when there isn't one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { isOwnSite, logoCandidates } from '../../lib/logic/logo.js';
import { findLogo, logoTile, platformMarks, LOGO_SIZE } from '../../lib/tenant-logos.js';
import { SiteError } from '../../lib/site-fetch.js';
import { initials, tintOf, TINTS } from '../../console/js/initials.js';

const AT = 'https://harbor.example/';
test('the home-screen icon wins, then a large icon, then a header logo, then a small icon', () => {
  const html = `<link rel="icon" href="/small.png" sizes="32x32"><link rel="icon" sizes="192x192" href="/big.png">
    <link rel="apple-touch-icon" href="/touch.png"><header><img class="logo" src="img/head.png?a=1&amp;b=2"></header><img class="logo" src="/footer.png">`;
  assert.deepEqual(logoCandidates(html, AT), ['touch.png', 'big.png', 'img/head.png?a=1&b=2', 'small.png'].map((p) => AT + p));
});
test('the picture in the header\'s link home is a logo even when nothing says so; one in another link is not', () => {
  const header = (a) => `<link rel="icon" href="/small.png"><header><div>${a}</div></header>`;
  assert.deepEqual(logoCandidates(header('<a class="x_1" href="/"><img src="/files/a1.png" alt=""><span>Harbor</span></a>'), AT), [`${AT}files/a1.png`, `${AT}small.png`]);
  for (const a of ['<a href="/sale"><img src="/sale.png" alt=""></a>', '<a href="#"><img src="/menu.png" alt=""></a>', '<a href="https://maker.example/"><img src="/maker.png" alt=""></a>', '<img src="/hero.png" alt="">'])
    assert.deepEqual(logoCandidates(header(a), AT), [`${AT}small.png`], a);
});
test('nothing is guessed, and only http(s) addresses count', () => {
  assert.deepEqual(logoCandidates('<h1>No icons</h1>', AT), []);
  assert.deepEqual(logoCandidates('<link rel="icon" href="data:image/png;base64,AAAA"><link rel="icon" href="javascript:x"><!-- <link rel="icon" href="/old.png"> -->', AT), []);
});
test('the platform\'s own picture is never taken for a tenant\'s', () => {
  const html = '<link rel="apple-touch-icon" href="/brand/restful-180.png"><link rel="icon" href="/sites/platform/icon.png"><link rel="icon" href="/sites/starter/brand/favicon.svg"><link rel="icon" href="/restfulness/i.png">';
  assert.deepEqual(logoCandidates(html, AT), ['brand/restful-180.png', 'restfulness/i.png'].map((p) => AT + p), 'control');
  assert.deepEqual(logoCandidates(html, AT, ['restful', 'Restful']), [`${AT}restfulness/i.png`]);
});
test('an address that leads somewhere else is not the tenant\'s site', () => {
  assert.equal(isOwnSite('https://www.harbor.example/home', ['harbor.example']), true);
  assert.equal(isOwnSite('https://parked.example/', ['harbor.example']), false);
});

const px = async (png, x, y) => { const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true }); const i = (y * info.width + x) * info.channels; return [...data.subarray(i, i + 3)]; };
const art = (background, w = 300, h = 60) => sharp({ create: { width: w, height: h, channels: 4, background } }).extend({ top: 100, bottom: 100, left: 20, right: 20, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
test('a tile is square and solid; a dark logo sits on white, a light one on dark, a full icon fills it', async () => {
  const dark = await logoTile(await art('#203040'));
  const m = await sharp(dark).metadata();
  assert.deepEqual([m.width, m.height, m.hasAlpha, m.format], [LOGO_SIZE, LOGO_SIZE, false, 'png']);
  assert.deepEqual(await px(dark, 2, 2), [255, 255, 255]);
  assert.deepEqual(await px(await logoTile(await art('#ffffff')), 2, 2), [23, 33, 43]);
  assert.deepEqual(await px(await logoTile(await sharp({ create: { width: 180, height: 180, channels: 3, background: '#aa2200' } }).png().toBuffer()), 1, 1), [170, 34, 0]);
  await assert.rejects(logoTile(Buffer.from('<html>not a picture</html>')));
  await assert.rejects(logoTile(await art({ r: 0, g: 0, b: 0, alpha: 0 })), /empty/);
});
test('finding a logo: ok, none and failed are three answers, and the next picture is tried', async () => {
  const good = await art('#203040');
  const t = { host: 'harbor.example', hosts: ['harbor.example'], platform: ['restful'] };
  const page = (html, url = AT) => async () => ({ url, html });
  const two = '<link rel="apple-touch-icon" href="/broken.png"><link rel="icon" sizes="192x192" href="/ok.png">';
  const ok = await findLogo(t, { page: page(two), picture: async (u) => (u.endsWith('ok.png') ? good : Buffer.from('x')) });
  assert.equal(ok.state, 'ok');
  assert.equal((await findLogo(t, { page: page('<p>hi</p>') })).state, 'none');
  assert.match((await findLogo(t, { page: page(two, 'https://parked.example/') })).why, /another website \(parked\.example\)/);
  assert.equal((await findLogo(t, { page: async () => { throw new SiteError(new URL(AT), 'it took too long'); } })).state, 'failed');
  assert.equal((await findLogo(t, { page: page(two), picture: async () => Buffer.from('x') })).state, 'failed');
});
test('the platform\'s own icon, under any file name, is not a tenant\'s logo', async () => {
  const theirs = await art('#4f46e5'); const mine = await art('#203040');
  const pictures = { 'https://platform.example/logo.png': theirs, [`${AT}logo.png`]: theirs, [`${AT}mine.png`]: mine };
  const picture = async (u) => { if (!pictures[u]) throw new Error('404'); return pictures[u]; };
  const icon = (href, url) => async () => ({ url, html: `<link rel="icon" href="${href}">` });
  const avoid = await platformMarks('https://platform.example', { page: icon('/logo.png', 'https://platform.example/'), picture });
  assert.equal(avoid.size, 1);
  const t = { host: 'harbor.example', hosts: ['harbor.example'], platform: ['platform'], avoid };
  const r = await findLogo(t, { page: icon('/logo.png', AT), picture });
  assert.deepEqual([r.state, r.png], ['none', null]); assert.match(r.why, /only the platform's own icon/);
  assert.equal((await findLogo({ ...t, avoid: undefined }, { page: icon('/logo.png', AT), picture })).state, 'ok', 'control');
  assert.equal((await findLogo(t, { page: icon('/mine.png', AT), picture })).state, 'ok');
  // Uploaded by the tenant into its own folder, the same file is its logo (D53).
  const id = '0f1e2d3c-4b5a-4678-9abc-def012345678'; const at = (who) => `https://files.example/brand/${who}/logo-1.png`;
  for (const who of [id, '11111111-2222-4333-8444-555555555555']) pictures[at(who)] = theirs;
  assert.equal((await findLogo({ ...t, id }, { page: icon(at(id), AT), picture })).state, 'ok', 'its own folder');
  assert.equal((await findLogo({ ...t, id }, { page: icon(at('11111111-2222-4333-8444-555555555555'), AT), picture })).state, 'none', 'another folder');
  assert.equal((await findLogo({ ...t, id }, { page: icon('/logo.png', AT), picture })).state, 'none', 'the platform\'s default');
  assert.equal((await findLogo({ ...t, id: 'brand' }, { page: icon(at(id), AT), picture })).state, 'none', 'a short id proves nothing');
  assert.equal(await platformMarks('https://platform.example', { page: async () => { throw new Error('down'); }, picture }), null, 'unread is not "has none"');
  assert.equal(await platformMarks('https://platform.example', { page: icon('/gone.png', 'https://platform.example/'), picture }), null);
});
test('without a logo: a name\'s initials, always on the same tint', () => {
  assert.deepEqual(['The Harbor Kitchen', "Riley's", 'the and', '', null, '\u00c9cole de Judo'].map(initials), ['HK', 'R', 'TA', '?', '?', '\u00c9D']);
  assert.equal(tintOf('Harbor'), tintOf('Harbor'));
  assert.ok(['a', 'Harbor', 'Jissen', ''].every((n) => tintOf(n) >= 0 && tintOf(n) < TINTS));
});
test('a logo over a page\'s 2 MB is still read, up to the picture limit; a page\'s limit is unchanged', async () => {
  const { fetchPage, fetchPicture, LIMITS } = await import('../../lib/site-fetch.js');
  const http = await import('node:http');
  const sizes = { '/logo.png': 5_000_000, '/huge.png': LIMITS.pictureBytes + 1 };
  const server = http.createServer((req, res) => {
    if (req.url === '/') { res.setHeader('content-type', 'text/html'); res.end('x'.repeat(5_000_000)); return; }
    res.setHeader('content-type', 'image/png'); res.end(Buffer.alloc(sizes[req.url], 7));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => { server.once('listening', r); });
  const at = (p) => `http://store.example:${server.address().port}${p}`;
  const o = { allowPrivate: true, ports: true, resolve: (h, opts, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]) };
  try {
    assert.equal((await fetchPicture(at('/logo.png'), o)).length, 5_000_000);
    await assert.rejects(fetchPicture(at('/huge.png'), o), /too large/);
    await assert.rejects(fetchPage(at('/'), o), /too large \(over 2 MB\)/, 'a page keeps its own limit');
  } finally { server.close(); server.closeAllConnections(); }
});
