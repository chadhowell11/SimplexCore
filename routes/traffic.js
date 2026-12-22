// @ts-check
// Telemetry for operators (D27): every website's line, one tenant in full, admin use, and Results beside a company's
// Presence Score. Reads SimplexCore's own database only.
import { Router } from 'express';
import { corePool } from '../lib/db.js';
import { HttpError } from '../lib/errors.js';
import { telemetryOn, trafficEnvName, trafficKey } from '../lib/env.js';
import { requireOperator } from '../lib/auth/session.js';
import { DAY_CHOICES } from '../lib/logic/telemetry/report.js';
import { adminUse, companyResults, tenantTraffic, websites } from '../lib/telemetry-store.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
/** @param {unknown} v */
function daysOf(v) {
  const d = v === undefined ? 28 : Number(v);
  if (!DAY_CHOICES.includes(d)) throw new HttpError(400, 'VALIDATION', `days must be one of ${DAY_CHOICES.join(', ')}.`);
  return d;
}
/** Whether a platform has a usable key here (never the key itself). @param {string} product @returns {'set' | 'not_set' | 'too_short'} */
function keyState(product) {
  try { return trafficKey(product) ? 'set' : 'not_set'; } catch { return 'too_short'; }
}
/** Only platforms that may send counts can be asked about. @param {unknown} v */
async function productOf(v) {
  const keys = (await corePool().query(`select key from core.products where data_scope = 'directory' order by sort, key`)).rows.map((r) => r.key);
  if (!keys.includes(String(v))) throw new HttpError(404, 'NO_SUCH_PRODUCT', `Telemetry covers: ${keys.join(', ')}.`);
  return String(v);
}

export function trafficRoutes() {
  const r = Router();
  r.use(requireOperator);
  r.get('/', wrap(async (req, res) => {
    const product = req.query.product ? await productOf(req.query.product) : null;
    const out = await websites(daysOf(req.query.days), product);
    res.json({ on: telemetryOn(), websites: out.websites, products: out.products.map((p) => ({ ...p, key_state: keyState(p.key), key_env: trafficEnvName(p.key) })) });
  }));
  r.get('/admin/:product', wrap(async (req, res) => {
    res.json(await adminUse(await productOf(req.params.product), daysOf(req.query.days)));
  }));
  r.get('/results/:company', wrap(async (req, res) => {
    if (!/^\d{1,18}$/.test(String(req.params.company))) throw new HttpError(404, 'NO_SUCH_COMPANY', 'There is no such company.');
    res.json({ results: await companyResults(String(req.params.company)) });
  }));
  r.get('/tenant/:product/:tenant', wrap(async (req, res) => {
    const out = await tenantTraffic(await productOf(req.params.product), String(req.params.tenant), daysOf(req.query.days));
    if (!out) throw new HttpError(404, 'NO_SUCH_PRODUCT', 'There is no such platform.');
    res.json(out);
  }));
  return r;
}
