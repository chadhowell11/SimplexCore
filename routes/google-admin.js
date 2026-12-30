// @ts-check
// Google Business Profile for operators (D55): what is set up, who is connected, what needs a look, and Disconnect. Never
// a token, a review or a post's words.
import { Router } from 'express';
import { corePool } from '../lib/db.js';
import { HttpError } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { gbpEnvName, gbpKey, gbpMissing, gbpOn } from '../lib/env.js';
import { requireOperator } from '../lib/auth/session.js';
import { redirectAddress } from '../lib/google-business.js';
import { disconnect, googleOverview } from '../lib/google-store.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
/** @param {string} product @returns {'set' | 'not_set' | 'too_short'} */
function keyState(product) { try { return gbpKey(product) ? 'set' : 'not_set'; } catch { return 'too_short'; } }

export function googleAdminRoutes() {
  const r = Router();
  r.use(requireOperator);
  r.get('/', wrap(async (_req, res) => {
    const products = (await corePool().query(`select key, name from core.products where data_scope = 'directory' order by sort, key`)).rows;
    res.json({ on: gbpOn(), missing: gbpMissing(), redirect: redirectAddress(), products: products.map((p) => ({ ...p, key_state: keyState(p.key), key_env: gbpEnvName(p.key) })), ...(await googleOverview()) });
  }));
  r.post('/disconnect', wrap(async (req, res) => {
    const { product, tenant } = req.body || {};
    if (typeof product !== 'string' || typeof tenant !== 'string') throw new HttpError(400, 'VALIDATION', 'product and tenant are needed.');
    const out = await disconnect(product, tenant);
    if (!out.disconnected) throw new HttpError(404, 'NOT_CONNECTED', 'There is no connection to remove. Reload the page.');
    await audit({ operatorId: /** @type {any} */ (req).operator.id, action: 'google.disconnect', target: `${product}/${tenant}`, detail: { from: out.title, to: null, removed_on_google: out.removed_on_google }, ip: req.ip });
    res.json(out);
  }));
  return r;
}
