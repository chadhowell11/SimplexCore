// @ts-check
// The Express app, without listening or timers (server.js does those), so tests can mount it alone.
import express from 'express';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHealth, errorHandler, HEALTH_WRITE_SQL, securityHeaders } from '@simplexit/ops';
import { normalizeHost, tenantMiddleware } from '@simplexit/tenancy';
import { platformQuery } from './lib/db.js';
import { proof, PROOF_PATH } from './lib/domains.js';
import { providerWebhook } from './lib/email.js';
import { isProduction } from './lib/env.js';
import { notFound } from './lib/errors.js';
import { report } from './lib/observe.js';
import { tenants } from './lib/registry.js';
import { stripeWebhook } from './lib/stripe.js';
import { asCounted, counts } from './lib/telemetry.js';
import { accessToken } from './lib/session.js';
import { sameOriginWrites } from './middleware/auth.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { consoleRoutes } from './routes/console.js';
import { pageRoutes } from './routes/pages.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const KIT = dirname(dirname(createRequire(import.meta.url).resolve('@simplexit/admin-ui')));
const TELEMETRY_JS = createRequire(import.meta.url).resolve('@simplexit/telemetry/browser.js');
export const CSP = "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render's edge
  app.use(securityHeaders({ production: isProduction(), csp: CSP }));

  // Answered on any host, before a tenant is looked up.
  const health = createHealth({ checks: { read: () => platformQuery('select 1'), write: () => platformQuery(HEALTH_WRITE_SQL), registry: () => tenants().loaded() } });
  app.get('/healthz', health.handler);
  app.post('/webhooks/stripe/:mode', express.raw({ type: () => true, limit: '1mb' }), stripeWebhook.expressHandler);
  app.post('/webhooks/email', express.raw({ type: () => true, limit: '256kb' }), async (req, res) => { res.sendStatus(await providerWebhook(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '', req.headers)); });

  app.use(tenantMiddleware({ registry: tenants(), scheme: 'https' }));
  app.get(PROOF_PATH, (/** @type {any} */ req, res) => { if (!req.tenant) throw notFound(); res.set('Cache-Control', 'no-store').json(proof(normalizeHost(req.headers.host), req.tenant.id)); });
  app.post('/e', counts().handler({ tenantOf: (req) => (req.tenant && req.tenant.status === 'live' ? asCounted(req.tenant) : null), isStaff: (req) => !!accessToken(req) }));

  const files = { index: false, setHeaders: (/** @type {any} */ res) => res.set('Cache-Control', 'no-cache') };
  app.use('/kit', express.static(KIT, files));
  app.use('/assets', express.static(join(ROOT, 'web', 'assets'), files));
  app.get('/js/telemetry.js', (_req, res) => res.sendFile(TELEMETRY_JS));

  app.use('/api', sameOriginWrites, express.json({ limit: '64kb' }));
  app.use('/api/auth', authRoutes());
  app.use('/api/admin', adminRoutes());
  app.use('/api/console', consoleRoutes());
  app.use(pageRoutes());
  app.use((_req, _res, next) => next(notFound()));
  app.use(errorHandler({ log: () => {}, capture: (e, c) => report(e, { area: 'request', ...c }) }));
  return app;
}
