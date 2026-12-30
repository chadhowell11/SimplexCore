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
  // The Presence Score (D11)
  googleKey: 'SXC_GOOGLE_KEY',
  presence: 'SXC_PRESENCE',
  aiKey: 'SXC_AI_KEY',
  ai: 'SXC_AI',
  presenceAiCents: 'SXC_PRESENCE_AI_CENTS',
  feedPrefix: 'SXC_FEED_KEY_',
  // Telemetry (D27)
  telemetry: 'SXC_TELEMETRY',
  trafficPrefix: 'SXC_TRAFFIC_KEY_',
  // The SimplexIT Meta app (D31)
  meta: 'SXC_META',
  metaAppId: 'SXC_META_APP_ID',
  metaAppSecret: 'SXC_META_APP_SECRET',
  metaConfigId: 'SXC_META_CONFIG_ID',
  metaSealKey: 'SXC_META_SEAL_KEY',
  metaGraphVersion: 'SXC_META_GRAPH_VERSION',
  metaPrefix: 'SXC_META_KEY_',
  // The SimplexIT Google Business Profile project (D55)
  gbp: 'SXC_GBP',
  gbpClientId: 'SXC_GBP_CLIENT_ID',
  gbpClientSecret: 'SXC_GBP_CLIENT_SECRET',
  gbpSealKey: 'SXC_GBP_SEAL_KEY',
  gbpPrefix: 'SXC_GBP_KEY_',
  // Tests only: local fakes of Google Places, PageSpeed, the model, Meta and Google Business Profile. Refused in production.
  testPlacesBase: 'SXC_TEST_PLACES_BASE',
  testSpeedBase: 'SXC_TEST_SPEED_BASE',
  testAiBase: 'SXC_TEST_AI_BASE',
  testMetaBase: 'SXC_TEST_META_BASE',
  testGbpBase: 'SXC_TEST_GBP_BASE',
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

/* ---------------- the Presence Score (D11) ---------------- */

/** Off when SXC_PRESENCE is off, false, 0 or no: no Google, PageSpeed or website call is made. Unset means on. */
export function presenceOn() { return !/^(off|false|0|no)$/i.test(read(ENV.presence) || ''); }
/** A Google Cloud API key with the Places API (New) and the PageSpeed Insights API enabled, or null ("not configured"). */
export function googleKey() { return read(ENV.googleKey); }
/** Off when SXC_AI is off, false, 0 or no: the design grade is never asked for. Unset means on (a key is still needed). */
export function aiOn() { return !/^(off|false|0|no)$/i.test(read(ENV.ai) || ''); }
/** The Anthropic API key for the design grade, or null ("not configured"). */
export function aiKey() { return read(ENV.aiKey); }
/** SimplexCore's monthly budget for AI design grades, in cents (default $25, as on Restful). */
export function presenceAiCents() {
  const v = read(ENV.presenceAiCents);
  if (v === null) return 2500;
  if (!/^\d{1,6}$/.test(v)) throw new Error(`${ENV.presenceAiCents} must be a whole number of cents`);
  return Number(v);
}

/** @param {string} productKey */
export function feedEnvName(productKey) {
  if (!/^[a-z][a-z0-9_]*$/.test(productKey)) throw new Error(`bad product key: ${productKey}`);
  return `${ENV.feedPrefix}${productKey.toUpperCase()}`;
}
/** The key a platform sends to read its approved Presence scans (SXC_FEED_KEY_<PRODUCT>), or null: the feed is off for it. @param {string} productKey */
export function feedKey(productKey) {
  const v = read(feedEnvName(productKey));
  if (v && v.length < 32) throw new Error(`${feedEnvName(productKey)} must be at least 32 characters`);
  return v;
}

/* ---------------- telemetry (D27) ---------------- */

/** Off when SXC_TELEMETRY is off, false, 0 or no: the collector answers 503 and stores nothing. Unset means on. */
export function telemetryOn() { return !/^(off|false|0|no)$/i.test(read(ENV.telemetry) || ''); }
/** @param {string} productKey */
export function trafficEnvName(productKey) {
  if (!/^[a-z][a-z0-9_]*$/.test(productKey)) throw new Error(`bad product key: ${productKey}`);
  return `${ENV.trafficPrefix}${productKey.toUpperCase()}`;
}
/** The key a platform sends its counts and reads its traffic with, or null: telemetry is off for it. @param {string} productKey */
export function trafficKey(productKey) {
  const v = read(trafficEnvName(productKey));
  if (v && v.length < 32) throw new Error(`${trafficEnvName(productKey)} must be at least 32 characters`);
  return v;
}

/* ---------------- the SimplexIT Meta app (D31) ---------------- */

/** The newest Graph API version on 2026-12-24 (v27.0, released 2026-11-04). A new app can't call an older one. */
export const META_GRAPH_VERSION = 'v27.0';
/** Off when SXC_META is off, false, 0 or no: nothing is sent to Meta and platforms are told so. Unset means on. */
export function metaOn() { return !/^(off|false|0|no)$/i.test(read(ENV.meta) || ''); }
/** 32-byte key (64 hex characters) that seals Meta's tokens at rest. Its own key, never the authenticator one. */
export function metaSealKey() {
  const v = read(ENV.metaSealKey);
  if (!v) return null;
  if (!/^[0-9a-f]{64}$/i.test(v)) throw new Error(`${ENV.metaSealKey} must be 64 hex characters (32 bytes)`);
  return Buffer.from(v, 'hex');
}
/**
 * The Meta app a platform connects through, or null ("not configured"). A platform can have an app of its own
 * (SXC_META_APP_ID_RESTFUL and SXC_META_APP_SECRET_RESTFUL); without one it uses the shared app, if there is one.
 * Half of an app of its own is not configured: it never falls back to the shared one by accident.
 * configId: the Facebook Login for Business configuration; without it the permissions are asked for by name.
 * @typedef {{ id: string, secret: string, configId: string | null, own: boolean }} MetaApp
 * @param {string} productKey @returns {MetaApp | null}
 */
export function metaApp(productKey) {
  const own = metaAppNames(productKey), use = read(own.id) || read(own.secret) ? own : { id: ENV.metaAppId, secret: ENV.metaAppSecret, configId: ENV.metaConfigId };
  const id = read(use.id), secret = read(use.secret);
  return id && secret ? { id, secret, configId: read(use.configId), own: use === own } : null;
}
/** The names of a platform's own app variables. @param {string} productKey */
export function metaAppNames(productKey) {
  if (!/^[a-z][a-z0-9_]*$/.test(productKey)) throw new Error(`bad product key: ${productKey}`);
  const k = productKey.toUpperCase();
  return { id: `${ENV.metaAppId}_${k}`, secret: `${ENV.metaAppSecret}_${k}`, configId: `${ENV.metaConfigId}_${k}` };
}
/** What every platform needs before anyone can connect, by name (never a value). @returns {string[]} */
export function metaMissing() {
  const seal = read(ENV.metaSealKey);
  return [...(seal && /^[0-9a-f]{64}$/i.test(seal) ? [] : [ENV.metaSealKey]), ...(read(ENV.publicOrigin) ? [] : [ENV.publicOrigin])];
}
export function metaGraphVersion() {
  const v = read(ENV.metaGraphVersion);
  if (v && !/^v\d+\.\d+$/.test(v)) throw new Error(`${ENV.metaGraphVersion} must look like ${META_GRAPH_VERSION}`);
  return v || META_GRAPH_VERSION;
}
/** @param {string} productKey */
export function metaEnvName(productKey) {
  if (!/^[a-z][a-z0-9_]*$/.test(productKey)) throw new Error(`bad product key: ${productKey}`);
  return `${ENV.metaPrefix}${productKey.toUpperCase()}`;
}
/** The key a platform connects its tenants and posts for them with, or null: Meta is off for it. @param {string} productKey */
export function metaKey(productKey) {
  const v = read(metaEnvName(productKey));
  if (v && v.length < 32) throw new Error(`${metaEnvName(productKey)} must be at least 32 characters`);
  return v;
}

/* ---------------- Google Business Profile (D55) ---------------- */

/** Off when SXC_GBP is off, false, 0 or no: nothing is sent to Google and platforms are told so. Unset means on (keys are still needed). */
export function gbpOn() { return !/^(off|false|0|no)$/i.test(read(ENV.gbp) || ''); }
/**
 * The one OAuth client every platform connects through, or null ("not configured").
 * @typedef {{ id: string, secret: string }} GbpApp
 * @returns {GbpApp | null}
 */
export function gbpApp() {
  const id = read(ENV.gbpClientId), secret = read(ENV.gbpClientSecret);
  return id && secret ? { id, secret } : null;
}
/** 32-byte key (64 hex characters) that seals Google's permissions at rest. Its own key, never another one. */
export function gbpSealKey() {
  const v = read(ENV.gbpSealKey);
  if (!v) return null;
  if (!/^[0-9a-f]{64}$/i.test(v)) throw new Error(`${ENV.gbpSealKey} must be 64 hex characters (32 bytes)`);
  return Buffer.from(v, 'hex');
}
/** What is needed before anyone can connect, by name (never a value). @returns {string[]} */
export function gbpMissing() {
  const seal = read(ENV.gbpSealKey);
  return [...(read(ENV.gbpClientId) ? [] : [ENV.gbpClientId]), ...(read(ENV.gbpClientSecret) ? [] : [ENV.gbpClientSecret]),
    ...(seal && /^[0-9a-f]{64}$/i.test(seal) ? [] : [ENV.gbpSealKey]), ...(read(ENV.publicOrigin) ? [] : [ENV.publicOrigin])];
}
/** @param {string} productKey */
export function gbpEnvName(productKey) {
  if (!/^[a-z][a-z0-9_]*$/.test(productKey)) throw new Error(`bad product key: ${productKey}`);
  return `${ENV.gbpPrefix}${productKey.toUpperCase()}`;
}
/** The key a platform uses Google for its tenants with, or null: it is off for that platform. @param {string} productKey */
export function gbpKey(productKey) {
  const v = read(gbpEnvName(productKey));
  if (v && v.length < 32) throw new Error(`${gbpEnvName(productKey)} must be at least 32 characters`);
  return v;
}

/** A test-only base address, refused in production. @param {'testPlacesBase' | 'testSpeedBase' | 'testAiBase' | 'testMetaBase' | 'testGbpBase'} which */
export function testBase(which) {
  const v = read(ENV[which]);
  if (!v) return null;
  if (isProduction()) throw new Error(`${ENV[which]} is for tests and is refused in production`);
  return v.replace(/\/+$/, '');
}
