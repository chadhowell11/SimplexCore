import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { base32Encode, base32Decode, codeAt, matchStep, stepOf, sealSecret, openSecret, otpauthUrl } from '../../lib/auth/totp.js';
import { hashPassword, verifyPassword, MIN_PASSWORD } from '../../lib/auth/password.js';

// RFC 6238 appendix B, SHA-1, last six digits.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

test('base32 round-trips', () => {
  const b = randomBytes(20);
  assert.deepEqual(base32Decode(base32Encode(b)), b);
  assert.equal(RFC_SECRET, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
});

test('codes match the RFC 6238 vectors', () => {
  assert.equal(codeAt(RFC_SECRET, Math.floor(59 / 30)), '287082');
  assert.equal(codeAt(RFC_SECRET, Math.floor(1111111109 / 30)), '081804');
  assert.equal(codeAt(RFC_SECRET, Math.floor(2000000000 / 30)), '279037');
});

test('a code matches its step and the neighbours, and is refused at or before the last used step', () => {
  const now = new Date(1_800_000_000_000);
  const s = stepOf(now);
  assert.equal(matchStep(RFC_SECRET, codeAt(RFC_SECRET, s), now, null), s);
  assert.equal(matchStep(RFC_SECRET, codeAt(RFC_SECRET, s - 1), now, null), s - 1);
  assert.equal(matchStep(RFC_SECRET, codeAt(RFC_SECRET, s - 2), now, null), null, 'outside the window');
  assert.equal(matchStep(RFC_SECRET, codeAt(RFC_SECRET, s), now, s), null, 'replay refused');
  assert.equal(matchStep(RFC_SECRET, '12345', now, null), null);
  assert.equal(matchStep(RFC_SECRET, 'abcdef', now, null), null);
});

test('secrets are sealed with AES-GCM and refuse the wrong key', () => {
  const key = randomBytes(32);
  const sealed = sealSecret(RFC_SECRET, key);
  assert.notEqual(sealed.includes(RFC_SECRET), true);
  assert.equal(openSecret(sealed, key), RFC_SECRET);
  assert.throws(() => openSecret(sealed, randomBytes(32)));
});

test('otpauth URL names the issuer and the account', () => {
  assert.match(otpauthUrl('a@b.co', RFC_SECRET), /^otpauth:\/\/totp\/SimplexCore:a%40b\.co\?secret=GEZ.*&issuer=SimplexCore/);
});

test('passwords: scrypt, verified, wrong ones refused, short ones refused', async () => {
  const h = await hashPassword('correct horse battery');
  assert.match(h, /^scrypt\$/);
  assert.equal(await verifyPassword('correct horse battery', h), true);
  assert.equal(await verifyPassword('correct horse batterY', h), false);
  assert.equal(await verifyPassword('x', 'garbage'), false);
  await assert.rejects(hashPassword('x'.repeat(MIN_PASSWORD - 1)));
});
