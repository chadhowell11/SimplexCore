// @ts-check
// The read-only feed a platform calls to show a tenant its approved Presence Score (D11). SimplexCore never writes to a
// platform; a platform reads from here when it chooses. Each platform has its own key (SXC_FEED_KEY_<PRODUCT>, at least
// 32 characters), sent as `Authorization: Bearer <key>`. No key set: the feed is off for that platform (404). Only scans
// an operator approved are served, never a draft or a withdrawn one.
import { Router } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../lib/errors.js';
import { feedKey } from '../lib/env.js';
import { feedFor } from '../lib/presence-store.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const digest = (/** @type {string} */ s) => createHash('sha256').update(s).digest();

/** Is `given` this platform's key? Compared in constant time. @param {string} productKey @param {string} given */
export function feedAuthorized(productKey, given) {
  if (!/^[a-z][a-z0-9_]*$/.test(productKey)) return 'off';
  const want = feedKey(productKey);
  if (!want) return 'off';
  return given && timingSafeEqual(digest(given), digest(want)) ? 'ok' : 'denied';
}

export function feedRoutes() {
  const r = Router();
  r.get('/v1/presence/:product/:tenant', wrap(async (req, res) => {
    const product = String(req.params.product);
    const m = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
    const auth = feedAuthorized(product, m ? m[1] : '');
    if (auth === 'off') throw new HttpError(404, 'FEED_OFF', 'There is no Presence feed for this platform.');
    if (auth === 'denied') throw new HttpError(401, 'FEED_KEY', 'That isn\'t this platform\'s feed key.');
    const tenant = String(req.params.tenant);
    if (!tenant || tenant.length > 200) throw new HttpError(404, 'NOT_LINKED', 'This tenant isn\'t linked to a company.');
    const out = await feedFor(product, tenant);
    if (!out) throw new HttpError(404, 'NOT_LINKED', 'This tenant isn\'t linked to a company.');
    res.set('Cache-Control', 'no-store').json(out);
  }));
  r.use((req, _res, next) => next(new HttpError(404, 'NOT_FOUND', `No such feed: ${req.method} ${req.originalUrl}`)));
  return r;
}
