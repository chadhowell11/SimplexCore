import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createMailer, afterFailure, senderFor, missingTemplates, verifySvix, suppressionFrom, EmailError, MAX_ATTEMPTS } from '../index.js';

const content = { subject: 'Hi', text: 'Hello', html: '<p>Hello</p>' };
const fetchAnswer = (status, body, seen = []) => async (url, init) => { seen.push({ url, init }); return new Response(JSON.stringify(body), { status }); };

test('afterFailure: retry 1, 5, 15, 60 minutes, the fifth is final; setup problems wait without spending attempts', () => {
  assert.deepEqual([0, 1, 2, 3].map((a) => afterFailure('PROVIDER_UNAVAILABLE', a).retryInMinutes), [1, 5, 15, 60]);
  assert.equal(afterFailure('PROVIDER_UNAVAILABLE', MAX_ATTEMPTS - 1).status, 'failed');
  assert.deepEqual(afterFailure('NOT_CONFIGURED', 2), { status: 'pending', attempts: 2, retryInMinutes: 5, waiting: true });
  assert.deepEqual(afterFailure('PROVIDER_REFUSED', 0).attempts, 0);
  assert.equal(afterFailure('PROVIDER_REJECTED', 0).status, 'failed', 'about this message: not retried');
  assert.equal(afterFailure('BAD_ADDRESS', 0).status, 'failed');
});

test('send: the row id goes as the idempotency key; reply-to and headers are passed', async () => {
  const seen = [];
  const send = createMailer({ config: () => ({ apiKey: 're_x' }), fetchImpl: fetchAnswer(200, { id: 'msg_1' }, seen), log: () => {} });
  const r = await send({ to: 'Guest@Example.com', content, from: 'Carsons <hello@send.plat.test>', replyTo: 'owner@carsons.test', idempotencyKey: 'row-1', headers: { 'X-A': '1' } });
  assert.deepEqual(r, { status: 'sent', id: 'msg_1' });
  assert.equal(seen[0].init.headers['idempotency-key'], 'row-1');
  const body = JSON.parse(seen[0].init.body);
  assert.deepEqual(body.to, ['guest@example.com']);
  assert.equal(body.reply_to, 'owner@carsons.test');
  assert.deepEqual(body.headers, { 'X-A': '1' });
});

test('send: not configured is logged outside production and NOT_CONFIGURED in production; a null sender is never replaced', async () => {
  const logs = [];
  const dev = createMailer({ config: () => ({ apiKey: null }), log: (e) => logs.push(e) });
  assert.deepEqual(await dev({ to: 'a@b.test', content, from: 'X <x@y.test>' }), { status: 'logged' });
  const prod = createMailer({ config: () => ({ apiKey: 're_x' }), production: true, log: () => {}, fetchImpl: async () => assert.fail('must not send') });
  await assert.rejects(prod({ to: 'a@b.test', content, from: null }), (e) => e instanceof EmailError && e.code === 'NOT_CONFIGURED');
});

test('send: suppressed is never sent; an unreadable list is retryable, not "send anyway"', async () => {
  const send = createMailer({ config: () => ({ apiKey: 're_x' }), isSuppressed: async () => 'bounced', fetchImpl: async () => assert.fail('must not send'), log: () => {} });
  assert.deepEqual(await send({ to: 'a@b.test', content, from: 'X <x@y.test>' }), { status: 'suppressed', reason: 'bounced' });
  const broken = createMailer({ config: () => ({ apiKey: 're_x' }), isSuppressed: async () => { throw new Error('db'); }, fetchImpl: async () => assert.fail('must not send'), log: () => {} });
  await assert.rejects(broken({ to: 'a@b.test', content, from: 'X <x@y.test>' }), (e) => e.code === 'SUPPRESSION_UNREADABLE');
});

test('send: provider answers map to the right party', async () => {
  const code = async (status) => {
    const send = createMailer({ config: () => ({ apiKey: 're_x' }), fetchImpl: fetchAnswer(status, { message: 'no' }), log: () => {} });
    return send({ to: 'a@b.test', content, from: 'X <x@y.test>' }).then(() => 'sent', (e) => e.code);
  };
  assert.equal(await code(500), 'PROVIDER_UNAVAILABLE');
  assert.equal(await code(429), 'PROVIDER_UNAVAILABLE');
  assert.equal(await code(403), 'PROVIDER_REFUSED');
  assert.equal(await code(422), 'PROVIDER_REJECTED');
  const down = createMailer({ config: () => ({ apiKey: 're_x' }), fetchImpl: async () => { throw new Error('ECONNRESET'); }, log: () => {} });
  await assert.rejects(down({ to: 'a@b.test', content, from: 'X <x@y.test>' }), (e) => e.code === 'PROVIDER_UNREACHABLE');
  await assert.rejects(down({ to: 'not an address', content, from: 'X <x@y.test>' }), (e) => e.code === 'BAD_ADDRESS');
});

test('senderFor: platform, tenant on the platform domain, tenant own domain; none without a sending domain', () => {
  assert.deepEqual(senderFor({ platformName: 'Restful', sendingDomain: 'send.plat.test' }), { from: 'Restful <hello@send.plat.test>', replyTo: null, own: false });
  assert.deepEqual(senderFor({ platformName: 'Restful', sendingDomain: 'send.plat.test', tenant: { name: "Carson's, Table", replyTo: 'o@c.test' } }), { from: '"Carson\'s, Table" <hello@send.plat.test>', replyTo: 'o@c.test', own: false });
  assert.equal(senderFor({ platformName: 'R', sendingDomain: null, tenant: { name: 'C', ownDomain: 'carsons.test' } }).from, 'C <hello@carsons.test>');
  assert.equal(senderFor({ platformName: 'R', sendingDomain: null }), null);
});

test('missingTemplates: the template-per-event guard (positive control)', () => {
  assert.deepEqual(missingTemplates(['order.placed', 'order.ready'], { 'order.placed': () => content }), ['order.ready']);
  assert.deepEqual(missingTemplates(['order.placed'], { 'order.placed': () => content }), []);
});

test('verifySvix: a good signature within the window; a wrong one, an old one or a missing header fails', async () => {
  const raw = Buffer.from('test-secret-key-bytes');
  const secret = `whsec_${raw.toString('base64')}`;
  const now = 1_800_000_000_000, ts = String(now / 1000), id = 'msg_1', body = '{"type":"email.bounced"}';
  const sig = createHmac('sha256', raw).update(`${id}.${ts}.${body}`).digest('base64');
  const headers = { 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': `v1,bad v1,${sig}` };
  assert.equal(await verifySvix({ secret, headers, body, now }), true);
  assert.equal(await verifySvix({ secret, headers: { ...headers, 'svix-signature': 'v1,AAAA' }, body, now }), false);
  assert.equal(await verifySvix({ secret, headers, body: `${body} `, now }), false);
  assert.equal(await verifySvix({ secret, headers, body, now: now + 600_000 }), false);
  assert.equal(await verifySvix({ secret, headers: { ...headers, 'svix-id': undefined }, body, now }), false);
});

test('suppressionFrom: a hard bounce and a complaint suppress; a soft bounce and delivery do not', () => {
  assert.deepEqual(suppressionFrom({ type: 'email.bounced', data: { to: ['A@B.test'], bounce: { type: 'Permanent' } } }), { email: 'a@b.test', reason: 'bounced' });
  assert.equal(suppressionFrom({ type: 'email.bounced', data: { to: ['a@b.test'], bounce: { type: 'Transient' } } }), null);
  assert.deepEqual(suppressionFrom({ type: 'email.complained', data: { to: 'a@b.test' } }), { email: 'a@b.test', reason: 'complained' });
  assert.equal(suppressionFrom({ type: 'email.delivered', data: { to: ['a@b.test'] } }), null);
});
