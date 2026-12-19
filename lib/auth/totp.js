// @ts-check
// Authenticator codes (RFC 6238: SHA-1, 6 digits, 30 s steps), and the secret's encryption at rest (AES-256-GCM).
// Pure apart from randomBytes: the time is an input.
import { createHmac, randomBytes, createCipheriv, createDecipheriv, timingSafeEqual } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const STEP_S = 30;
export const WINDOW = 1; // accept the previous and next step too (clock drift)

/** @param {Buffer} buf */
export function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

/** @param {string} s */
export function base32Decode(s) {
  const clean = s.toUpperCase().replace(/[\s=]/g, '');
  let bits = 0, value = 0; const out = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('not base32');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export function newSecret() { return base32Encode(randomBytes(20)); }

/** @param {string} secret base32 @param {number} step */
export function codeAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const off = h[h.length - 1] & 15;
  const n = ((h[off] & 127) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

/** @param {Date} now */
export const stepOf = (now) => Math.floor(now.getTime() / 1000 / STEP_S);

/**
 * The time step a code matches, or null. A step at or before `lastStep` is refused, so a code works once.
 * @param {string} secret @param {string} code @param {Date} now @param {number|null} lastStep
 */
export function matchStep(secret, code, now, lastStep) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const base = stepOf(now);
  for (let d = -WINDOW; d <= WINDOW; d++) {
    const s = base + d;
    if (lastStep != null && s <= lastStep) continue;
    const want = Buffer.from(codeAt(secret, s));
    if (timingSafeEqual(want, Buffer.from(c))) return s;
  }
  return null;
}

/** @param {string} email @param {string} secret @param {string} issuer */
export function otpauthUrl(email, secret, issuer = 'SimplexCore') {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_S}`;
}

/** @param {string} secret @param {Buffer} key 32 bytes */
export function sealSecret(secret, key) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return `v1.${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${body.toString('base64')}`;
}

/** @param {string} sealed @param {Buffer} key */
export function openSecret(sealed, key) {
  const [v, iv, tag, body] = String(sealed).split('.');
  if (v !== 'v1') throw new Error('unknown secret format');
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(body, 'base64')), d.final()]).toString('utf8');
}
