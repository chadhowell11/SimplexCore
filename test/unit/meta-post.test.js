// What may be posted, and what Meta's errors mean (D31).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, MAX_PHOTOS, PLACES, SEND_AGAIN, fingerprint, graphProblem, readPost } from '../../lib/logic/meta-post.js';
import { ENV, metaApp, metaMissing } from '../../lib/env.js';

const now = new Date('2026-12-24T12:00:00Z');
const photo = { url: 'https://img.example.com/a.jpg' }, video = 'https://img.example.com/a.mp4';
const ok = (b) => { const r = readPost({ ref: 'p1', place: 'facebook', ...b }, now); assert.equal(r.ok, true, r.message); return r.post; };
const no = (b, re) => { const r = readPost({ ref: 'p1', place: 'facebook', ...b }, now); assert.equal(r.ok, false, JSON.stringify(b)); assert.match(r.message, re); };

test('every place and kind has a post that is accepted', () => {
  const sample = { facebook: { post: { message: 'Hi' }, video: { video }, story: { photos: [photo] } }, instagram: { post: { photos: [photo] }, reel: { video, message: 'Hi' }, story: { video } } };
  for (const place of PLACES) for (const kind of KINDS[place]) assert.equal(ok({ place, kind, ...sample[place][kind] }).kind, kind);
  assert.equal(ok({ message: 'Read this', link: 'https://example.com/x' }).link, 'https://example.com/x');
});
test('what Meta would refuse, or would do wrongly, is refused here first', () => {
  no({ ref: 'a b', message: 'x' }, /ref must/); no({ place: 'tiktok' }, /facebook, instagram/); no({ kind: 'reel', video }, /post, video, story/);
  no({}, /empty/); no({ message: '   ' }, /empty/); no({ place: 'instagram', message: 'words only' }, /at least one photo/);
  no({ place: 'instagram', photos: [photo], message: 'x'.repeat(2201) }, /2200/);
  no({ message: 'x', photos: Array(MAX_PHOTOS + 1).fill(photo) }, /at most 10/); assert.equal(ok({ message: 'x', photos: Array(MAX_PHOTOS).fill(photo) }).photos.length, MAX_PHOTOS);
  no({ message: 'x', photos: [photo], video }, /not both/); no({ message: 'x', video }, /kind video/); no({ place: 'instagram', video }, /kind reel/);
  no({ kind: 'story', photos: [photo, photo] }, /exactly one/); no({ kind: 'story', video }, /photo only/); no({ kind: 'story', photos: [photo], message: 'x' }, /no words/);
  no({ message: 'x', photos: [photo], link: 'https://example.com' }, /link goes only/);
  for (const url of ['http://img.example.com/a.jpg', 'https://localhost/a.jpg', 'https://127.0.0.1/a.jpg', 'https://u:p@example.com/a.jpg', 'https://example.com:8443/a', 'file:///etc/passwd', 5]) no({ message: 'x', photos: [{ url }] }, /public https/);
});
test('drafts and times: Facebook only, 10 minutes to 30 days, with a time zone', () => {
  const at = (ms) => new Date(now.getTime() + ms).toISOString();
  assert.equal(ok({ message: 'x', when: 'draft' }).when, 'draft');
  assert.equal(ok({ message: 'x', when: 'schedule', scheduled_for: at(12 * 60_000) }).scheduledFor.toISOString(), at(12 * 60_000));
  assert.ok(ok({ message: 'x', when: 'schedule', scheduled_for: at(30 * 86_400_000) }));
  for (const ms of [-1, 10 * 60_000, 30 * 86_400_000 + 1]) no({ message: 'x', when: 'schedule', scheduled_for: at(ms) }, /10 minutes/);
  no({ message: 'x', when: 'schedule', scheduled_for: '2027-01-01T10:00:00' }, /time zone/); no({ message: 'x', when: 'schedule' }, /time zone/);
  no({ place: 'instagram', photos: [photo], when: 'draft' }, /only be posted now/); no({ kind: 'story', photos: [photo], when: 'schedule', scheduled_for: at(9e6) }, /only be posted now/);
});
test('a fingerprint changes with anything a reader would see, and never holds the words', () => {
  const base = { message: 'Oysters tonight', photos: [photo] }; const f = fingerprint(ok(base));
  assert.equal(f, fingerprint(ok({ ...base, ref: 'other' })));
  for (const o of [{ message: 'Oysters today' }, { photos: [{ ...photo, alt: 'x' }] }, { photos: [] }, { when: 'draft' }]) assert.notEqual(f, fingerprint(ok({ ...base, ...o })));
  assert.match(f, /^[0-9a-f]{64}$/);
});
test('Meta\'s errors: reconnect, a clear no, gone, or not sure', () => {
  const kind = (e, s = 400) => graphProblem(e, s).kind;
  assert.equal(kind({ code: 190 }), 'token'); assert.equal(kind({ code: 200 }), 'refused'); assert.equal(kind({ code: 4 }), 'refused'); assert.equal(kind({ code: 100 }), 'refused');
  assert.equal(kind({ code: 100, error_subcode: 33 }), 'gone');
  for (const [e, s] of [[{ code: 1 }, 500], [{ code: 2 }, 400], [null, 502], [{ code: 7 }, 503]]) assert.equal(kind(e, s), 'unsure');
  assert.match(graphProblem({ code: 100, message: 'The photo is too large' }, 400).detail, /The photo is too large/);
  assert.ok(!SEND_AGAIN.includes('unknown') && !SEND_AGAIN.includes('posted') && !SEND_AGAIN.includes('sending'));
});
test('which app a platform uses: its own, else the shared one, never half of each', () => {
  const set = (o) => { for (const k of Object.keys(process.env)) if (k.startsWith(ENV.meta)) delete process.env[k]; Object.assign(process.env, o); };
  try {
    set({}); assert.equal(metaApp('restful'), null);
    set({ [ENV.metaAppId]: 's', [ENV.metaAppSecret]: 'ss' }); assert.deepEqual(metaApp('restful'), { id: 's', secret: 'ss', configId: null, own: false });
    set({ [ENV.metaAppId]: 's', [ENV.metaAppSecret]: 'ss', [`${ENV.metaAppId}_RESTFUL`]: 'r', [`${ENV.metaAppSecret}_RESTFUL`]: 'rs', [`${ENV.metaConfigId}_RESTFUL`]: 'c' });
    assert.deepEqual(metaApp('restful'), { id: 'r', secret: 'rs', configId: 'c', own: true }); assert.equal(metaApp('tatamiway').id, 's');
    set({ [ENV.metaAppId]: 's', [ENV.metaAppSecret]: 'ss', [`${ENV.metaAppId}_RESTFUL`]: 'r' }); assert.equal(metaApp('restful'), null);
    set({ [ENV.metaSealKey]: 'short' }); assert.ok(metaMissing().includes(ENV.metaSealKey));
  } finally { set({}); }
});
