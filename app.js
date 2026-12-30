// @ts-check
// The Express app (no listening, no timers: server.js does those, so tests can mount the app alone).
import express from 'express';
import { randomUUID } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { corePool } from './lib/db.js';
import { errorHandler } from './lib/errors.js';
import { sameOriginWrites } from './lib/auth/session.js';
import { authRoutes } from './routes/auth.js';
import { apiRoutes } from './routes/api.js';
import { presenceRoutes } from './routes/presence.js';
import { feedRoutes } from './routes/feed.js';
import { collectRoutes } from './routes/collect.js';
import { trafficRoutes } from './routes/traffic.js';
import { metaRoutes } from './routes/meta.js';
import { metaAdminRoutes } from './routes/meta-admin.js';
import { googleRoutes } from './routes/google.js';
import { googleAdminRoutes } from './routes/google-admin.js';
import { isProduction } from './lib/env.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
export const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; " +
  "font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/** @type {import('express').RequestHandler} */
function securityHeaders(req, res, next) {
  /** @type {any} */ (req).requestId = randomUUID();
  res.set({
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  if (isProduction()) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

/**
 * GET /healthz (Render's health check): 200 only when SimplexCore's database can be read AND written.
 * @param {{ pool?: () => import('pg').Pool }} [deps]
 * @returns {import('express').RequestHandler}
 */
export function healthz({ pool = corePool } = {}) {
  return async (_req, res) => {
    const out = { ok: false, db: 'error', write: 'error' };
    try {
      await pool().query('select 1');
      out.db = 'ok';
      await pool().query('insert into core.heartbeat (id, at) values (1, now()) on conflict (id) do update set at = excluded.at');
      out.write = 'ok';
    } catch (e) {
      console.error('healthz:', /** @type {Error} */ (e).message);
    }
    out.ok = out.db === 'ok' && out.write === 'ok';
    res.set('Cache-Control', 'no-store').status(out.ok ? 200 : 503).json(out);
  };
}

/** @param {{ presence?: Parameters<typeof presenceRoutes>[0], meta?: Parameters<typeof metaRoutes>[0] }} [deps] tests and probes only */
export function createApp(deps = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render's edge
  app.use(securityHeaders);
  app.get('/healthz', healthz());
  app.get('/robots.txt', (_req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'));
  // A social export upload is larger than any other request (lib/presence-social.js EXPORT_MAX_CHARS); its parser runs
  // first, and the general one below then leaves the parsed body alone.
  app.post(/^\/api\/presence\/companies\/\d{1,18}\/social$/, express.json({ limit: '256kb' }));
  app.use('/api', express.json({ limit: '32kb' }), sameOriginWrites);
  app.use('/api/auth', authRoutes());
  app.use('/api/presence', presenceRoutes(deps.presence));
  app.use('/api/traffic', trafficRoutes());
  app.use('/api/meta', metaAdminRoutes());
  app.use('/api/google', googleAdminRoutes());
  app.use('/api', apiRoutes());
  app.use('/feed', feedRoutes());
  app.use('/collect', collectRoutes());
  app.use('/meta', metaRoutes(deps.meta));
  app.use('/gbp', googleRoutes());
  app.use(express.static(join(ROOT, 'console'), { extensions: ['html'], index: 'index.html', setHeaders: (res) => res.set('Cache-Control', 'no-cache') }));
  app.use((_req, res) => res.status(404).sendFile(join(ROOT, 'console', '404.html')));
  app.use(errorHandler);
  return app;
}
