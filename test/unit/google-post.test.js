// What may be asked of a Google profile, and what Google's answers mean (D55).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUTTONS, CATEGORIES, KINDS, REPLY_MAX_BYTES, fingerprint, googleProblem, hoursView, postOutcome, readHours, readPost, readReply, reviewView } from '../../lib/logic/google-post.js';

const photo = 'https://img.example.com/a.jpg', event = { title: 'Oyster night', start_date: '2027-01-05' };
const ok = (b) => { const r = readPost({ ref: 'p1', message: 'Hi', ...b }); assert.equal(r.ok, true, r.message); return r.post.body; };
const no = (b, re) => { const r = readPost({ ref: 'p1', message: 'Hi', ...b }); assert.equal(r.ok, false, JSON.stringify(b)); assert.match(r.message, re); };

test('every kind has a post that is accepted, in Google\'s shape', () => {
  const sample = { update: {}, event: { event }, offer: { event }, photo: { message: undefined, photo } };
  for (const k of KINDS) assert.ok(ok({ kind: k, ...sample[k] }));
  assert.deepEqual(ok({ photo, button: { type: 'order', url: 'https://example.com/x' } }), { languageCode: 'en-US', summary: 'Hi', topicType: 'STANDARD', media: [{ mediaFormat: 'PHOTO', sourceUrl: photo }], callToAction: { actionType: 'ORDER', url: 'https://example.com/x' } });
  for (const type of Object.keys(BUTTONS)) assert.ok(ok({ button: type === 'call' ? { type } : { type, url: 'https://example.com/' } }));
  for (const category of Object.keys(CATEGORIES)) assert.equal(ok({ kind: 'photo', message: undefined, photo, category }).locationAssociation.category, CATEGORIES[category]);
  const all = ok({ kind: 'event', event }).event.schedule;
  assert.deepEqual([all.startDate, all.startTime.hours, all.endDate, all.endTime.hours, all.endTime.minutes], [{ year: 2027, month: 1, day: 5 }, 0, { year: 2027, month: 1, day: 5 }, 23, 59], 'no times means all day');
  assert.deepEqual(ok({ kind: 'offer', event, offer: { code: 'TEN', url: 'https://example.com/o', terms: 'One each' } }).offer, { couponCode: 'TEN', redeemOnlineUrl: 'https://example.com/o', termsConditions: 'One each' });
});
test('what Google would refuse, or would do wrongly, is refused here first', () => {
  no({ ref: 'a b' }, /ref must/); no({ kind: 'alert' }, /update, event, offer, photo/); no({ message: ' ' }, /1 to 1500/); no({ message: 'x'.repeat(1501) }, /1500/);
  for (const p of ['http://img.example.com/a.jpg', 'https://u:p@img.example.com/a.jpg', 'https://localhost/a.jpg', 'x']) no({ photo: p }, /public https/);
  no({ button: { type: 'constructor', url: photo } }, /button.type/); no({ button: { type: 'book' } }, /button.url/); no({ button: { type: 'call', url: photo } }, /no url/);
  no({ kind: 'photo', message: undefined }, /needs photo/); no({ kind: 'photo', photo }, /no words/); no({ kind: 'photo', message: undefined, photo, category: 'toString' }, /category/); no({ category: 'menu' }, /only with a photo/);
  no({ kind: 'event' }, /event.title/); no({ kind: 'event', event: { ...event, start_date: '2027-02-30' } }, /dates like/); no({ kind: 'event', event: { ...event, start_time: '18:00' } }, /both/);
  no({ kind: 'event', event: { ...event, start_time: '18:00', end_time: '17:00' } }, /end after/); no({ kind: 'event', event: { ...event, start_time: '18:00', end_time: '24:00' } }, /times like/);
  no({ event }, /kind event/); no({ kind: 'offer', event, button: { type: 'call' } }, /no button/);
  assert.doesNotMatch(readPost({ ref: 'p', message: 5, kind: 'SECRET' }).message, /SECRET/);
});
test('the same post has the same fingerprint, and any difference changes it', () => {
  const f = (b) => fingerprint(readPost({ ref: 'x', message: 'Hi', ...b }).post);
  assert.equal(f({}), f({ ref: 'y' })); assert.notEqual(f({}), f({ message: 'Hj' })); assert.notEqual(f({}), f({ photo }));
});
test('a reply is measured in bytes; a review without words, a name or a rating says so with null', () => {
  assert.equal(readReply('é'.repeat(REPLY_MAX_BYTES / 2)).ok, true); assert.equal(readReply('é'.repeat(REPLY_MAX_BYTES / 2 + 1)).ok, false); assert.equal(readReply('  ').ok, false);
  assert.deepEqual(reviewView({ reviewId: 'r', starRating: 'FOUR', reviewer: { isAnonymous: true, displayName: 'A Google user' } }), { id: 'r', rating: 4, comment: null, reviewer: null, created_at: null, updated_at: null, reply: null });
  assert.equal(reviewView({ starRating: 'STAR_RATING_UNSPECIFIED' }).rating, null);
});
test('hours go there and come back the same, over midnight too', () => {
  const h = { regular: [{ day: 'monday', open: '11:00', close: '22:30' }, { day: 'sunday', open: '18:00', close: '02:00' }, { day: 'tuesday', open: '00:00', close: '24:00' }], special: [{ date: '2026-12-31', open: '18:00', close: '01:00' }, { date: '2027-01-01', closed: true }] };
  const r = readHours(h); assert.equal(r.ok, true); assert.deepEqual(r.mask, ['regularHours', 'specialHours']);
  assert.deepEqual(r.body.regularHours.periods.map((p) => p.closeDay), ['MONDAY', 'MONDAY', 'TUESDAY']); assert.deepEqual(r.body.specialHours.specialHourPeriods[0].endDate, { year: 2027, month: 1, day: 1 });
  const back = hoursView(r.body); assert.deepEqual(back.special, [{ ...h.special[0], end_date: '2027-01-01' }, h.special[1]]); assert.deepEqual(readHours(back).body, r.body, 'what we show can be sent back');
  assert.deepEqual(readHours({ special: [] }).mask, ['specialHours'], 'only what was sent is written');
  assert.deepEqual(hoursView({}), { regular: null, special: [] }, 'none on Google is not "closed"');
  for (const bad of [{}, { regular: [] }, { regular: [{ day: 'funday', open: '11:00', close: '12:00' }] }, { regular: [{ day: 'monday', open: '24:00', close: '12:00' }] }, { special: [{ date: '2027-01-01' }] }, { special: [{ date: '2027-01-01', closed: true, open: '11:00' }] }, { special: [{ date: '2027-01-01', open: '11:00', close: '12:00', end_date: '2027-01-09' }] }]) assert.equal(readHours(bad).ok, false, JSON.stringify(bad));
});
test('each kind of answer from Google means one thing', () => {
  const kind = (status, err) => googleProblem(err, status).kind;
  assert.equal(kind(401, {}), 'token'); assert.equal(kind(403, { details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] }), 'token'); assert.equal(kind(403, { details: [{ reason: 'SERVICE_DISABLED' }] }), 'setup');
  assert.equal(kind(403, {}), 'denied'); assert.equal(kind(404, {}), 'gone'); assert.equal(kind(429, {}), 'refused'); assert.equal(kind(500, {}), 'unsure'); assert.equal(kind(502, null), 'unsure');
  assert.match(googleProblem({ message: 'Request contains an invalid argument.', details: [{ errorDetails: [{ message: 'Photo is too small' }] }] }, 400).detail, /Photo is too small/);
  assert.deepEqual(['LIVE', 'PROCESSING', 'REJECTED', undefined].map((state) => postOutcome({ state }).state), ['posted', 'processing', 'rejected', 'posted']);
});
