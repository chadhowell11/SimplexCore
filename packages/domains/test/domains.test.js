import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nextStatus, nextCheckDue, isProbeOutage, checkCustomHost, dnsInstructions, wwwPair, zoneOf, ownershipHost, checkTxt,
  proofBody, checkProof, probeDomain, renderProvider, hostingProvider, checkDomain, proofPath, STATUSES, STATUS_WORDS,
} from '../index.js';

const facts = (o = {}) => ({ txt: true, provider: 'verified', probe: true, ...o });

test('state machine: pending walks TXT, provider, probe; pending is never failed', () => {
  assert.equal(nextStatus('pending_dns', 0, facts({ txt: false })).status, 'pending_dns');
  assert.equal(nextStatus('pending_dns', 0, facts({ provider: 'unverified' })).step, 'provider');
  assert.equal(nextStatus('pending_dns', 0, facts({ probe: false })).status, 'pending_tls');
  const up = nextStatus('pending_tls', 0, facts());
  assert.deepEqual([up.status, up.verified, up.notify], ['active', true, true]);
  assert.equal(nextStatus('pending_dns', 0, facts({ provider: null })).status, 'active', 'manual provider: TXT and probe decide');
  assert.equal(nextStatus('pending_dns', 0, facts({ provider: 'rejected' })).status, 'failed');
});

test('state machine: active degrades only after three failures, keeps routing, recovers; an outage is not counted', () => {
  let s = { status: 'active', failures: 0 };
  for (let i = 0; i < 2; i++) { const t = nextStatus(s.status, s.failures, facts({ probe: false })); s = t; assert.equal(t.status, 'active'); assert.equal(t.verified, true); }
  const d = nextStatus(s.status, s.failures, facts({ probe: false }));
  assert.deepEqual([d.status, d.notify, d.verified], ['degraded', true, true]);
  assert.equal(nextStatus('degraded', 3, facts({ probe: false })).notify, false, 'tell once');
  const out = nextStatus('active', 1, facts({ probe: false, probeOutage: true }));
  assert.deepEqual([out.status, out.failures], ['active', 1]);
  const back = nextStatus('degraded', 5, facts());
  assert.deepEqual([back.status, back.failures, back.notify], ['active', 0, true]);
  assert.equal(nextStatus('active', 0, facts({ txt: false })).status, 'active', 'a live domain is not un-verified by its TXT going away');
});

test('nextCheckDue: live hourly, pending often then less, failed never', () => {
  const H = 3600_000, now = 100 * 24 * H;
  assert.equal(nextCheckDue('active', 0, now - 30 * 60_000, now), false);
  assert.equal(nextCheckDue('active', 0, now - H, now), true);
  assert.equal(nextCheckDue('pending_dns', now - H, now - 10 * 60_000, now), true);
  assert.equal(nextCheckDue('pending_dns', now - 20 * 24 * H, now - 2 * H, now), false);
  assert.equal(nextCheckDue('failed', 0, null, now), false);
  assert.equal(nextCheckDue('pending_tls', now, null, now), true);
  assert.deepEqual(Object.keys(STATUS_WORDS), [...STATUSES], 'a word for every state, generated from the list');
});

test('isProbeOutage: every live probe failed, two or more', () => {
  assert.equal(isProbeOutage([{ live: true, probe: false }, { live: true, probe: false }, { live: false, probe: false }]), true);
  assert.equal(isProbeOutage([{ live: true, probe: false }]), false);
  assert.equal(isProbeOutage([{ live: true, probe: false }, { live: true, probe: true }]), false);
});

test('checkCustomHost: refuses IPs, junk and the platform domain; finds apexes', () => {
  assert.deepEqual(checkCustomHost('https://WWW.Carsons.example/menu', 'plat.test'), { ok: true, host: 'www.carsons.example', apex: false });
  assert.equal(checkCustomHost('carsons.co.uk', 'plat.test').apex, true);
  for (const bad of ['1.2.3.4', 'carsons', '-x.example', 'x.plat.test', 'plat.test', 'a.123']) assert.equal(checkCustomHost(bad, 'plat.test').ok, false, bad);
  assert.equal(checkCustomHost('shop.localhost', 'plat.test').ok, false);
  assert.equal(checkCustomHost('shop.localhost', 'plat.test', { allowLocalhost: true }).ok, true);
});

test('dnsInstructions: one TXT for an apex and www pair, A for an apex, CNAME otherwise; zone-relative names', () => {
  const brand = { label: 'restful', name: 'Restful' };
  const apex = dnsInstructions('carsons.example', { token: 'tok', target: 'svc.onrender.com', apexIp: '216.24.57.1', brand });
  assert.deepEqual(apex.map((r) => [r.type, r.name, r.value]), [['TXT', '_restful', 'restful-verify=tok'], ['A', '@', '216.24.57.1']]);
  const www = dnsInstructions('www.carsons.example', { token: 'tok', target: 'svc.onrender.com', apexIp: 'x', brand });
  assert.deepEqual(www.map((r) => [r.type, r.name, r.value]), [['TXT', '_restful', 'restful-verify=tok'], ['CNAME', 'www', 'svc.onrender.com']]);
  const ms = dnsInstructions('shop.example.co.uk', { token: 't', target: 'svc', apexIp: 'x', brand: { label: 'morphsight', name: 'MorphSight', valuePrefix: 'ms-verify' } });
  assert.deepEqual(ms[0], { purpose: 'Proves you own the domain', type: 'TXT', name: '_morphsight.shop', value: 'ms-verify=t' });
  assert.equal(zoneOf('a.b.example.co.uk'), 'example.co.uk');
  assert.equal(wwwPair('example.com'), 'www.example.com');
  assert.equal(wwwPair('shop.example.com'), null);
  assert.equal(ownershipHost('www.example.com'), 'example.com');
});

test('checkTxt: the right token passes; DNS failing is "not yet"', async () => {
  const resolveTxt = async (name) => (name === '_restful.carsons.example' ? [['restful-verify=', 'tok']] : []);
  assert.equal(await checkTxt('www.carsons.example', 'tok', { label: 'restful', resolveTxt }), true);
  assert.equal(await checkTxt('carsons.example', 'other', { label: 'restful', resolveTxt }), false);
  assert.equal(await checkTxt('carsons.example', 'tok', { label: 'restful', resolveTxt: async () => { throw new Error('ENOTFOUND'); } }), false);
});

test('proof: only this platform, this host and this tenant pass', () => {
  const b = proofBody('restful', 'carsons.example', 't1', 'secret');
  assert.equal(checkProof(b, 'restful', 'carsons.example', 't1', 'secret'), true);
  assert.equal(checkProof(b, 'restful', 'carsons.example', 't2', 'secret'), false, 'another tenant');
  assert.equal(checkProof(b, 'tatamiway', 'carsons.example', 't1', 'secret'), false, 'another platform');
  assert.equal(checkProof(b, 'restful', 'carsons.example', 't1', 'other-secret'), false);
  assert.equal(checkProof({ ...b, proof: 'x' }, 'restful', 'carsons.example', 't1', 'secret'), false);
  assert.equal(checkProof(null, 'restful', 'carsons.example', 't1', 'secret'), false);
});

test('probeDomain: right proof, wrong proof, a redirect, a TLS failure', async () => {
  const ok = async (url, init) => { assert.equal(url, `https://carsons.example${proofPath('restful')}`); assert.equal(init.redirect, 'manual'); return Response.json(proofBody('restful', 'carsons.example', 't1', 's')); };
  assert.deepEqual(await probeDomain('carsons.example', { label: 'restful', tenantId: 't1', secret: 's', fetchImpl: ok }), { ok: true, error: null });
  assert.equal((await probeDomain('carsons.example', { label: 'restful', tenantId: 't2', secret: 's', fetchImpl: ok })).ok, false);
  assert.match((await probeDomain('x.example', { label: 'restful', tenantId: 't1', secret: 's', fetchImpl: async () => new Response('', { status: 301 }) })).error, /answered 301/);
  const tls = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'CERT_HAS_EXPIRED' } }); };
  assert.match((await probeDomain('x.example', { label: 'restful', tenantId: 't1', secret: 's', fetchImpl: tls })).error, /No valid certificate/);
});

test('Render provider: add, an existing domain, a refusal, Render down; manual without keys', async () => {
  const calls = [];
  const fake = async (url, init) => {
    calls.push([init.method, url.replace(/^.*custom-domains/, '')]);
    if (init.method === 'POST' && url.endsWith('custom-domains')) return JSON.parse(init.body).name === 'taken.example' ? Response.json({ message: 'taken' }, { status: 400 }) : JSON.parse(init.body).name === 'dup.example' ? new Response('', { status: 409 }) : Response.json([{ id: 'cd_1', verificationStatus: 'unverified' }], { status: 201 });
    if (init.method === 'POST') return new Response('', { status: 200 });
    if (init.method === 'GET') return Response.json({ id: 'cd_2', verificationStatus: 'verified' });
    return new Response('', { status: 204 });
  };
  const p = renderProvider({ apiKey: 'rnd', serviceId: 'srv-1', fetchImpl: fake });
  assert.deepEqual(await p.add('carsons.example'), { ok: true, id: 'cd_1', verified: false });
  assert.deepEqual(await p.add('dup.example'), { ok: true, id: 'cd_2', verified: true });
  assert.deepEqual(await p.add('taken.example'), { ok: false, permanent: true, error: 'taken' });
  const down = renderProvider({ apiKey: 'k', serviceId: 's', fetchImpl: async () => { throw new Error('ECONNREFUSED'); } });
  const r = await down.add('x.example');
  assert.equal(r.ok, false); assert.equal(r.permanent, false);
  assert.equal(hostingProvider({ apiKey: null, serviceId: 's' }).name, 'manual');
  assert.equal(hostingProvider({ apiKey: 'k', serviceId: 's' }).name, 'render');
});

test('checkDomain: a whole check from TXT to active, with the manual provider', async () => {
  const resolveTxt = async () => [['restful-verify=tok']];
  const fetchImpl = async () => Response.json(proofBody('restful', 'carsons.example', 't1', 's'));
  const row = { host: 'carsons.example', status: 'pending_dns', failures: 0, token: 'tok', tenantId: 't1' };
  const r = await checkDomain(row, { label: 'restful', secret: 's', provider: hostingProvider({}), resolveTxt, fetchImpl });
  assert.deepEqual([r.status, r.verified], ['active', true]);
  const noTxt = await checkDomain(row, { label: 'restful', secret: 's', provider: hostingProvider({}), resolveTxt: async () => [], fetchImpl: async () => assert.fail('no probe before the TXT') });
  assert.equal(noTxt.status, 'pending_dns');
});
