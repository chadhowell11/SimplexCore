// @ts-check
// The HTML pages. Signed-in pages are one small frame each: the script named in the nav registry draws the rest. Public
// pages are drawn here, on the server, with every value escaped.
import { Router } from 'express';
import { indexable } from '@simplexit/tenancy';
import { tenantDb } from '../lib/db.js';
import { featureOn } from '../lib/features.js';
import { inkOn } from '../lib/logic/colour.js';
import { notFound } from '../lib/errors.js';
import { iconPng, iconSvg, manifest } from '../lib/home-icon.js';
import { PLATFORM } from '../lib/platform.js';
import { consoleHost } from '../lib/registry.js';
import { urlOn } from '../lib/env.js';
import { counts } from '../lib/telemetry.js';
import { NAV } from '../web/assets/js/nav.js';
import { CONSOLE_NAV } from '../web/assets/js/console-nav.js';

const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** @param {{ title: string, script?: string, css: string, body?: string, index?: boolean, page?: string, app: { name: string, staff?: boolean } }} o */
const html = ({ title, script, css, body = '', index = false, page, app }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>${index ? '' : '<meta name="robots" content="noindex, nofollow">'}
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/${app.staff ? 'staff' : 'site'}.webmanifest"><meta name="apple-mobile-web-app-title" content="${esc(app.name)}">
<script src="/kit/js/theme-head.js" data-theme-key="exampleco-theme"></script>
<link rel="stylesheet" href="/kit/css/kit.css"><link rel="stylesheet" href="/assets/css/${css}.css"><link rel="stylesheet" href="/brand.css">
<script src="/brand.js"></script>${script ? `<script type="module" src="${script}"></script>` : ''}${page && counts().on ? `<script type="module" src="/js/telemetry.js" data-page="${page}"></script>` : ''}
</head><body>${body}</body></html>`;

/** @param {any} req */
const brandOf = (req) => (req.tenant ? { name: req.tenant.name, mark: req.tenant.name.slice(0, 1).toUpperCase() } : { name: PLATFORM.name, mark: PLATFORM.name.slice(0, 1) });
/** @param {any} req */
const iconOf = (req) => ({ name: brandOf(req).name, accent: req.tenant ? req.tenant.accent : PLATFORM.accent });

export function pageRoutes() {
  const r = Router();
  const noStore = (/** @type {any} */ res) => res.set('Cache-Control', 'no-store');
  r.get('/brand.js', (req, res) => noStore(res).type('js').send(`window.__BRAND__ = ${JSON.stringify(brandOf(req)).replace(/</g, '\\u003c')};`));
  r.get('/brand.css', (/** @type {any} */ req, res) => {
    const a = req.tenant && /^#[0-9a-f]{6}$/.test(req.tenant.accent || '') ? req.tenant.accent : null;
    noStore(res).type('css').send(a ? `.btn.primary, .mark { background: ${a}; color: ${inkOn(a)}; }\n` : '');
  });
  // The icon and name a phone's home screen uses (UI-UX-STANDARD §6.7): this tenant's own, or the platform's.
  const soon = (/** @type {any} */ res) => res.set('Cache-Control', 'public, max-age=3600');
  r.get('/favicon.svg', (req, res) => soon(res).type('svg').send(iconSvg(iconOf(req), 5)));
  for (const [path, size] of /** @type {[string, number][]} */ ([['/apple-touch-icon.png', 180], ['/icon-192.png', 192], ['/icon-512.png', 512]])) r.get(path, async (req, res) => { const png = await iconPng(iconOf(req), size); soon(res).type('png').send(png); });
  r.get('/site.webmanifest', (req, res) => soon(res).type('application/manifest+json').send(JSON.stringify(manifest(iconOf(req), '/'))));
  r.get('/staff.webmanifest', (/** @type {any} */ req, res) => soon(res).type('application/manifest+json').send(JSON.stringify(manifest(iconOf(req), req.tenant ? '/admin' : '/'))));
  r.get('/robots.txt', (/** @type {any} */ req, res) => res.type('text').send(req.tenant && indexable(req.tenant, req.headers.host) ? 'User-agent: *\nDisallow: /admin\n' : 'User-agent: *\nDisallow: /\n'));

  for (const [path, title] of [['/login', 'Sign in'], ['/set-password', 'Choose a password']]) {
    r.get(path, (/** @type {any} */ req, res) => {
      if (!req.tenant && req.hostMatch.kind !== 'console') throw notFound();
      noStore(res).send(html({ title: `${title} · ${brandOf(req).name}`, css: 'app', script: `/assets/js${path}.js`, app: { name: brandOf(req).name, staff: true } }));
    });
  }
  /** @param {string} area @param {{ key: string, href: string, label: string }[]} nav @param {(req: any) => boolean} here */
  const frames = (area, nav, here) => nav.forEach((n) => r.get(n.href, (/** @type {any} */ req, res, next) => (here(req) ? noStore(res).send(html({ title: n.label, css: 'app', script: `/assets/js/${area}/${n.key}.js`, app: { name: brandOf(req).name, staff: true } })) : next())));
  frames('admin', NAV, (req) => !!req.tenant);
  frames('console', CONSOLE_NAV, (req) => req.hostMatch.kind === 'console');
  r.get(['/platform', '/platform/*rest'], (/** @type {any} */ req, res, next) => (req.hostMatch.kind === 'platform' ? res.redirect(302, urlOn(consoleHost())) : next()));

  r.get('/', async (/** @type {any} */ req, res, next) => {
    if (req.hostMatch.kind === 'platform') return res.send(html({ title: PLATFORM.name, css: 'site', app: { name: PLATFORM.name }, body: `<main class="site"><h1>${esc(PLATFORM.name)}</h1><p>${esc(PLATFORM.tagline)}</p></main>` }));
    if (!req.tenant) return next();
    // Three states, three different pages: updates, none yet (nothing is said), and couldn't be read (which says so).
    let list = '';
    if (featureOn(req.tenant, 'updates')) {
      try {
        const rows = (await tenantDb({ tenantId: req.tenant.id }).query('select title, body from public.updates order by created_at desc limit 20')).rows;
        if (rows.length) list = `<section aria-label="Updates"><h2>Updates</h2>${rows.map((u) => `<article class="panel"><h3>${esc(u.title)}</h3><p>${esc(u.body).replace(/\n/g, '<br>')}</p></article>`).join('')}</section>`;
      } catch (e) {
        console.error(`public page: updates for ${req.tenant.slug} could not be read:`, /** @type {Error} */ (e).message);
        list = '<p class="notice warn" role="status">We can&#39;t show the latest updates right now. Please try again in a moment.</p>';
      }
    }
    const index = indexable(req.tenant, req.headers.host);
    if (!index) res.set('X-Robots-Tag', 'noindex, nofollow');
    res.set('Cache-Control', 'no-cache').send(html({ title: req.tenant.name, css: 'site', index, page: 'home', app: { name: req.tenant.name }, body: `<main class="site"><h1>${esc(req.tenant.name)}</h1>${list}</main>` }));
  });
  return r;
}
