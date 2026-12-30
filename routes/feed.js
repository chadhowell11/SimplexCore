// @ts-check
// The feed a platform calls to show a tenant its approved Presence Score (D11), and the door it asks for a scan at (D38:
// POST /v1/presence/:product/requests, a business and never a person). SimplexCore never writes to a
// platform; a platform calls here when it chooses. Each platform has its own key (SXC_FEED_KEY_<PRODUCT>, at least
// 32 characters), sent as `Authorization: Bearer <key>`. No key set: the feed is off for that platform (404). Only scans
// an operator approved are served, never a draft or a withdrawn one.
import express, { Router } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../lib/errors.js';
import { feedKey, gbpKey, gbpOn, metaKey, metaOn, trafficKey } from '../lib/env.js';
import { feedFor } from '../lib/presence-store.js';
import { askForScan } from '../lib/presence-requests.js';
import { parseRequest } from '../lib/logic/presence/request.js';
import { siteTraffic, sendsTelemetry } from '../lib/telemetry-store.js';
import { DAY_CHOICES } from '../lib/logic/telemetry/report.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const digest = (/** @type {string} */ s) => createHash('sha256').update(s).digest();

/** Is `given` this platform's key? Compared in constant time. @param {string} productKey @param {string} given @param {(k: string) => string | null} keyOf */
function authorized(productKey, given, keyOf) {
  if (!/^[a-z][a-z0-9_]*$/.test(productKey)) return 'off';
  const want = keyOf(productKey);
  if (!want) return 'off';
  return given && timingSafeEqual(digest(given), digest(want)) ? 'ok' : 'denied';
}
/** The Presence feed's key. @param {string} productKey @param {string} given */
export const feedAuthorized = (productKey, given) => authorized(productKey, given, feedKey);
/** Telemetry's own key (D27): sending counts and reading them back, and nothing else. @param {string} productKey @param {string} given */
export const trafficAuthorized = (productKey, given) => authorized(productKey, given, trafficKey);

/** @param {import('express').Request} req */
const bearer = (req) => { const m = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || ''); return m ? m[1] : ''; };

/** Refuses anyone but this platform, before anything else about the request is read. @type {import('express').RequestHandler} */
export const requireTrafficKey = wrap(async (req, res, next) => {
  const product = String(req.params.product);
  const auth = trafficAuthorized(product, bearer(req));
  if (auth === 'off') throw new HttpError(404, 'TRAFFIC_OFF', 'Telemetry is not set up for this platform.');
  if (auth === 'denied') throw new HttpError(401, 'TRAFFIC_KEY', 'That isn\'t this platform\'s telemetry key.');
  // OwnHealth and any other platform read for counts or health alone can never use this, even with a key set.
  if (!(await sendsTelemetry(product))) throw new HttpError(404, 'TRAFFIC_OFF', 'Telemetry is not set up for this platform.');
  next();
});

/** The Meta app's own key (D31): connecting tenants and posting for them, and nothing else. @type {import('express').RequestHandler} */
export const requireMetaKey = wrap(async (req, res, next) => {
  const product = String(req.params.product);
  const auth = authorized(product, bearer(req), metaKey);
  if (auth === 'denied') throw new HttpError(401, 'META_KEY', 'That isn\'t this platform\'s Meta key.');
  // OwnHealth and any other platform read for counts or health alone can never use this, even with a key set.
  if (auth === 'off' || !(await sendsTelemetry(product))) throw new HttpError(404, 'META_NOT_FOR_PLATFORM', 'Facebook and Instagram are not set up for this platform.');
  // Switched off, a tenant can still see its connection and still disconnect.
  if (!metaOn() && req.method !== 'GET' && !(req.method === 'DELETE' && req.path === '/connection')) throw new HttpError(503, 'META_OFF', 'SimplexIT\'s Facebook and Instagram connection is switched off just now. Nothing was sent.');
  next();
});

/** Google Business Profile's own key (D55): connecting tenants and acting on their profiles, and nothing else. @type {import('express').RequestHandler} */
export const requireGbpKey = wrap(async (req, res, next) => {
  const product = String(req.params.product);
  const auth = authorized(product, bearer(req), gbpKey);
  if (auth === 'denied') throw new HttpError(401, 'GOOGLE_KEY', 'That isn\'t this platform\'s Google key.');
  // OwnHealth and any other platform read for counts or health alone can never use this, even with a key set.
  if (auth === 'off' || !(await sendsTelemetry(product))) throw new HttpError(404, 'GOOGLE_NOT_FOR_PLATFORM', 'Google Business Profile is not set up for this platform.');
  // Switched off, a tenant can still see its connection and still disconnect.
  if (!gbpOn() && !(['GET', 'DELETE'].includes(req.method) && req.path === '/connection')) throw new HttpError(503, 'GOOGLE_OFF', 'SimplexIT\'s Google connection is switched off just now. Nothing was sent.');
  next();
});

/** The Presence feed's key, before anything else about the request is read. @type {import('express').RequestHandler} */
export const requireFeedKey = wrap(async (req, res, next) => {
  const auth = feedAuthorized(String(req.params.product), bearer(req));
  if (auth === 'off') throw new HttpError(404, 'FEED_OFF', 'There is no Presence feed for this platform.');
  if (auth === 'denied') throw new HttpError(401, 'FEED_KEY', 'That isn\'t this platform\'s feed key.');
  next();
});

export function feedRoutes() {
  const r = Router();
  // Ask for a scan (D38). Kept and answered at once; the monitor makes it, and an operator approves it.
  r.post('/v1/presence/:product/requests', requireFeedKey, express.json({ limit: '8kb' }), wrap(async (req, res) => {
    const product = String(req.params.product);
    // OwnHealth and any other platform read for counts or health alone can never use this, even with a key set.
    if (!(await sendsTelemetry(product))) throw new HttpError(404, 'FEED_OFF', 'There is no Presence feed for this platform.');
    const b = parseRequest(req.body);
    if ('error' in b) throw new HttpError(400, 'VALIDATION', b.error);
    const out = await askForScan(product, b.request);
    res.status(out.repeat ? 200 : 202).json({ state: out.state, repeat: out.repeat });
  }));
  r.get('/v1/presence/:product/:tenant', requireFeedKey, wrap(async (req, res) => {
    const product = String(req.params.product);
    const tenant = String(req.params.tenant);
    if (!tenant || tenant.length > 200) throw new HttpError(404, 'NOT_LINKED', 'This tenant isn\'t linked to a company.');
    const out = await feedFor(product, tenant);
    if (!out) throw new HttpError(404, 'NOT_LINKED', 'This tenant isn\'t linked to a company.');
    res.set('Cache-Control', 'no-store').json(out);
  }));
  // One tenant's website report, for the platform's own admin page (D27). Never the admin counts. The platform checks
  // that whoever is asking may see this tenant.
  r.get('/v1/traffic/:product/:tenant', requireTrafficKey, wrap(async (req, res) => {
    const days = req.query.days === undefined ? 28 : Number(req.query.days);
    if (!DAY_CHOICES.includes(days)) throw new HttpError(400, 'VALIDATION', `days must be one of ${DAY_CHOICES.join(', ')}.`);
    const out = await siteTraffic(String(req.params.product), String(req.params.tenant), days);
    res.set('Cache-Control', 'no-store').json(out);
  }));
  r.use((req, _res, next) => next(new HttpError(404, 'NOT_FOUND', `No such feed: ${req.method} ${req.originalUrl}`)));
  return r;
}
