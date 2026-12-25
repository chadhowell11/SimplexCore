// What a platform may ask to have scanned (D38): a business, and never a person.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRequest } from '../../lib/logic/presence/request.js';

const demo = { ref: 'demo:1', kind: 'demo_request', name: 'Harbor Street Kitchen', city: 'Springfield', website: null };
const err = (/** @type {any} */ b) => /** @type {any} */ (parseRequest(b)).error;

test('a demo request and a sign-up are read; blanks become null', () => {
  assert.deepEqual(parseRequest({ ...demo, website: '  ' }), { request: { ...demo, website: null, tenant_id: null } });
  const up = { ref: 'signup:t1', kind: 'sign_up', name: 'Harbor', website: 'harbor.example', tenant_id: 't1' };
  assert.deepEqual(parseRequest(up), { request: { ...up, city: null } });
});

test('a field about a person is refused, and never repeated back', () => {
  for (const extra of [{ email: 'pat@example.com' }, { contact: 'Pat Doe' }, { phone: '555' }]) {
    const e = err({ ...demo, ...extra });
    assert.match(e, /only these fields/);
    assert.ok(!e.includes(Object.values(extra)[0]) && !e.includes(Object.keys(extra)[0]));
  }
});

test('what is missing or doesn\'t fit is refused', () => {
  assert.match(err(null), /JSON/); assert.match(err([demo]), /JSON/);
  assert.match(err({ ...demo, ref: 'has space' }), /ref/);
  assert.match(err({ ...demo, kind: 'other' }), /demo_request, sign_up/);
  assert.match(err({ ...demo, name: '' }), /name/);
  assert.match(err({ ...demo, name: 7 }), /must be text/);
  assert.match(err({ ...demo, website: 'x'.repeat(501) }), /website/);
  assert.match(err({ ...demo, tenant_id: 't1' }), /goes with a sign_up/);
  assert.match(err({ ...demo, kind: 'sign_up', website: 'a.example' }), /goes with a sign_up/);
  assert.match(err({ ...demo, kind: 'sign_up', tenant_id: 't1' }), /needs the website/);
});
