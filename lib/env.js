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

export function isProduction() { return process.env.NODE_ENV === 'production'; }
export function port() { return Number(process.env.PORT) || 8080; }
