// @ts-check
// The one file that reads SimplexCore's own environment (SXC_*). Everything else imports from here,
// and test/static/env-boundary.test.js fails on `process.env.SXC_` anywhere else.
//
// A product's read-only database address lives in SXC_READER_<KEY> (KEY = the product key in capitals,
// for example SXC_READER_RESTFUL). It is never stored in the database and never sent to the browser.

export const ENV = Object.freeze({
  databaseUrl: 'SXC_DATABASE_URL',
  totpKey: 'SXC_TOTP_KEY',
  publicOrigin: 'SXC_PUBLIC_ORIGIN',
  monitor: 'SXC_MONITOR',
  readerPrefix: 'SXC_READER_',
  resendKey: 'SXC_RESEND_KEY',
  alertFrom: 'SXC_ALERT_FROM',
  alertTo: 'SXC_ALERT_TO',
  databaseCa: 'SXC_DATABASE_CA',
});

/** @param {string} name */
function read(name) {
  const v = process.env[name];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

export function databaseUrl() { return read(ENV.databaseUrl); }

/** 32-byte key (64 hex characters) that encrypts operators' authenticator secrets at rest. */
export function totpKey() {
  const v = read(ENV.totpKey);
  if (!v) return null;
  if (!/^[0-9a-f]{64}$/i.test(v)) throw new Error(`${ENV.totpKey} must be 64 hex characters (32 bytes)`);
  return Buffer.from(v, 'hex');
}

/** https://console.example.com — the console's own address; cookies are Secure when it is https. */
export function publicOrigin() { return read(ENV.publicOrigin); }

/** The background monitor runs unless SXC_MONITOR is "off" (the kill switch). */
export function monitorOn() { return (read(ENV.monitor) || 'on').toLowerCase() !== 'off'; }

/** @param {string} productKey */
export function readerEnvName(productKey) {
  if (!/^[a-z][a-z0-9_]*$/.test(productKey)) throw new Error(`bad product key: ${productKey}`);
  return `${ENV.readerPrefix}${productKey.toUpperCase()}`;
}

/** @param {string} productKey @returns {string|null} */
export function readerUrl(productKey) { return read(readerEnvName(productKey)); }

/**
 * Where alerts go, or null when alerts are not configured (a state of its own, never "failed").
 * SXC_ALERT_TO may list several addresses, separated by commas.
 * @returns {{ key: string, from: string, to: string[] }|null}
 */
export function alertConfig() {
  const key = read(ENV.resendKey), from = read(ENV.alertFrom), to = read(ENV.alertTo);
  if (!key || !from || !to) return null;
  const list = to.split(',').map((x) => x.trim()).filter(Boolean);
  return list.length ? { key, from, to: list } : null;
}

/**
 * The certificate authority to check database certificates against (Supabase's, downloaded from its dashboard),
 * as PEM. Render keeps line breaks; a value pasted as one line with literal \n is accepted too. null = not set.
 */
export function databaseCa() {
  const v = read(ENV.databaseCa);
  if (!v) return null;
  const pem = v.replace(/\\n/g, '\n');
  if (!pem.includes('-----BEGIN CERTIFICATE-----')) throw new Error(`${ENV.databaseCa} must be a PEM certificate (-----BEGIN CERTIFICATE-----)`);
  return pem;
}

export function isProduction() { return process.env.NODE_ENV === 'production'; }
export function port() { return Number(process.env.PORT) || 8080; }
