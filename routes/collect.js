// @ts-check
// Where a platform sends its counts (D27, docs/TELEMETRY-DESIGN.md §5b). The one door a platform writes to in
// SimplexCore: daily counts, never an event about one visit or person. SimplexCore still never writes to a platform.
//
//   POST /collect/v1/counts/:product       a batch of counts; 202 applied, 200 already had it, 503 not stored (retry)
//   PUT  /collect/v1/days/:product/:day    a finished day's own totals, naming every tracked tenant
//
// Order matters: the platform's key is checked before the body is read. SXC_TELEMETRY=off answers 503 to everyone.
import express, { Router } from 'express';
import { HttpError } from '../lib/errors.js';
import { telemetryOn } from '../lib/env.js';
import { parseBatch, parseClose } from '../lib/logic/telemetry/rows.js';
import { applyBatch, closeDay } from '../lib/telemetry-store.js';
import { requireTrafficKey } from './feed.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const today = () => new Date().toISOString().slice(0, 10);

export function collectRoutes() {
  const r = Router();
  r.use((_req, _res, next) => next(telemetryOn() ? undefined : new HttpError(503, 'TELEMETRY_OFF', 'Telemetry is switched off. Nothing was saved.')));
  r.post('/v1/counts/:product', requireTrafficKey, express.json({ limit: '256kb' }), wrap(async (req, res) => {
    const b = parseBatch(req.body, today());
    if ('error' in b) throw new HttpError(400, 'VALIDATION', b.error);
    const out = await applyBatch(String(req.params.product), b.batch, b.rows);
    if (b.refused.length) console.warn(`telemetry ${req.params.product}: refused ${b.refused.length} rows (${b.refused[0].why})`);
    res.status(out.repeat ? 200 : 202).json({ ...out, refused: b.refused.slice(0, 20), refused_count: b.refused.length });
  }));
  // Item names make this one larger than a batch: every dish of every tenant, once a night.
  r.put('/v1/days/:product/:day', requireTrafficKey, express.json({ limit: '2mb' }), wrap(async (req, res) => {
    const day = String(req.params.day);
    const b = parseClose(req.body, day, today());
    if ('error' in b) throw new HttpError(400, 'VALIDATION', b.error);
    res.json(await closeDay(String(req.params.product), day, b.tenants));
  }));
  r.use((req, _res, next) => next(new HttpError(404, 'NOT_FOUND', `No such collector: ${req.method} ${req.originalUrl}`)));
  return r;
}
