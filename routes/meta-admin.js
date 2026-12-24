// @ts-check
// Meta for operators (D31): what is set up, who is connected, what needs a look, and Disconnect. Never a token, and
// never a post's words (they aren't kept).
import { Router } from 'express';
import { corePool } from '../lib/db.js';
import { HttpError } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { metaApp, metaAppNames, metaEnvName, metaGraphVersion, metaKey, metaMissing, metaOn } from '../lib/env.js';
import { requireOperator } from '../lib/auth/session.js';
import { metaAddresses } from '../lib/meta.js';
import { disconnect, metaOverview } from '../lib/meta-store.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
/** @param {string} product @returns {'set' | 'not_set' | 'too_short'} */
function keyState(product) { try { return metaKey(product) ? 'set' : 'not_set'; } catch { return 'too_short'; } }

export function metaAdminRoutes() {
  const r = Router();
  r.use(requireOperator);
  r.get('/', wrap(async (_req, res) => {
    const products = (await corePool().query(`select key, name from core.products where data_scope = 'directory' order by sort, key`)).rows;
    res.json({
      on: metaOn(), missing: metaMissing(), graph_version: metaGraphVersion(), addresses: metaAddresses(),
      products: products.map((p) => { const app = metaApp(p.key);
        return { ...p, app: app ? (app.own ? 'own' : 'shared') : null, app_id: app ? app.id : null, app_env: metaAppNames(p.key).id, login_configuration: !!(app && app.configId), key_state: keyState(p.key), key_env: metaEnvName(p.key) }; }),
      ...(await metaOverview()),
    });
  }));
  r.post('/disconnect', wrap(async (req, res) => {
    const { product, tenant } = req.body || {};
    if (typeof product !== 'string' || typeof tenant !== 'string') throw new HttpError(400, 'VALIDATION', 'product and tenant are needed.');
    const out = await disconnect(product, tenant);
    if (!out.disconnected) throw new HttpError(404, 'NOT_CONNECTED', 'There is no connection to remove. Reload the page.');
    await audit({ operatorId: /** @type {any} */ (req).operator.id, action: 'meta.disconnect', target: `${product}/${tenant}`, detail: { from: out.page_name, to: null, removed_on_meta: out.removed_on_meta }, ip: req.ip });
    res.json(out);
  }));
  return r;
}
