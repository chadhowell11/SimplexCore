// @ts-check
// The Presence Score in the console (D11), for signed-in operators: scan any business, read the report, approve or
// withdraw it, mark a baseline, and say which platform tenant a company is. Scans call Google and the model
// (lib/presence.js); nothing here calls a platform.
import { Router } from 'express';
import { HttpError } from '../lib/errors.js';
import { requireOperator } from '../lib/auth/session.js';
import { collectPresence, findPlaces, presenceStatus, SourceError, isPlaceId, DESIGN_PURPOSE, SOCIAL_PURPOSE, readPosts } from '../lib/presence.js';
import { saveScan, getScan, listScans, decideScan, linkTenant, unlinkTenant, setAutoApprove, setSchedule } from '../lib/presence-store.js';
import { listImports, importBaseline } from '../lib/presence-import.js';
import { openRequests, retryRequest } from '../lib/presence-requests.js';
import { runSocial, getSocial, decideSocial } from '../lib/presence-social.js';
import { profileList, profileFor } from '../lib/logic/presence/profiles.js';
import { spentThisMonth } from '../lib/ai.js';
import { scanReport, kickoffReport } from '../lib/presence-report.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const who = (/** @type {any} */ req) => ({ operatorId: req.operator.id, ip: req.ip || null });

/** One scan at a time per server: a scan holds Google's quota and the model for up to a minute. */
let running = false;

/** @param {{ statusFn?: typeof presenceStatus, collect?: typeof collectPresence, find?: typeof findPlaces, read?: typeof readPosts }} [deps] tests only */
export function presenceRoutes(deps = {}) {
  const status = deps.statusFn || presenceStatus;
  const collect = deps.collect || collectPresence;
  const find = deps.find || findPlaces;
  const read = deps.read || readPosts;
  const r = Router();
  r.use(requireOperator);

  r.get('/status', wrap(async (_req, res) => {
    const s = status();
    const cents = async (/** @type {string} */ purpose) => { try { return Math.ceil((await spentThisMonth(purpose)) / 10_000); } catch { return null; } };   // unknown, never 0
    const [spentCents, socialSpentCents] = await Promise.all([cents(DESIGN_PURPOSE), cents(SOCIAL_PURPOSE)]);
    res.json({ ...s, spentCents, socialSpentCents, industries: profileList() });
  }));

  r.get('/find', wrap(async (req, res) => {
    const text = String(req.query.q || '').trim();
    if (text.length < 3) throw new HttpError(400, 'VALIDATION', 'Type at least 3 characters: a business name and its town.');
    try { res.json({ places: await find(text) }); } catch (e) {
      if (!(e instanceof SourceError)) throw e;
      if (e.state === 'off') throw new HttpError(409, 'PRESENCE_OFF', 'Presence scans are switched off on this server (SXC_PRESENCE).');
      if (e.state === 'not_configured') throw new HttpError(409, 'GOOGLE_NOT_CONFIGURED', 'Google isn\'t connected: SXC_GOOGLE_KEY is needed on the server. You can still scan a website by its address.');
      throw new HttpError(502, 'GOOGLE_UNREACHABLE', `Google couldn't be searched: ${e.why}.`);
    }
  }));

  r.post('/scans', wrap(async (req, res) => {
    if (!status().enabled) throw new HttpError(409, 'PRESENCE_OFF', 'Presence scans are switched off on this server (SXC_PRESENCE).');
    const b = req.body || {};
    const placeId = b.placeId == null || b.placeId === '' ? null : String(b.placeId);
    if (placeId && !isPlaceId(placeId)) throw new HttpError(400, 'VALIDATION', 'That isn\'t a Google listing id.');
    const website = b.website == null ? null : String(b.website).trim().slice(0, 500) || null;
    if (!placeId && !website) throw new HttpError(400, 'VALIDATION', 'Pick a Google listing or type a website address.');
    const industry = b.industry == null || b.industry === '' || b.industry === 'detect' ? null : String(b.industry);
    if (industry && !profileFor(industry)) throw new HttpError(400, 'VALIDATION', `Unknown industry "${industry}". Industries: ${profileList().map((p) => p.key).join(', ')}.`);
    const city = b.city == null ? null : String(b.city).trim().slice(0, 100) || null;
    if (running) throw new HttpError(409, 'SCAN_RUNNING', 'Another scan is running. Try again in a minute.');
    running = true;
    try {
      const found = await collect({ placeId, website, city, industry });
      res.status(201).json(await saveScan(found, who(req)));
    } finally { running = false; }
  }));

  r.get('/scans', wrap(async (req, res) => {
    res.json({ scans: await listScans({ company: req.query.company ? String(req.query.company) : null, status: req.query.status ? String(req.query.status) : null, search: String(req.query.q || '') }) });
  }));

  r.get('/scans/:id', wrap(async (req, res) => { res.json(await getScan(String(req.params.id))); }));
  // The printed reports (D24), in the brand of the platform selling (?brand=, else the business's own default).
  r.get('/scans/:id/report', wrap(async (req, res) => { res.json(await scanReport(String(req.params.id), req.query.brand)); }));
  r.get('/companies/:id/kickoff', wrap(async (req, res) => { res.json(await kickoffReport(String(req.params.id), req.query.brand)); }));

  for (const action of /** @type {const} */ (['approve', 'withdraw', 'baseline', 'unbaseline'])) {
    r.post(`/scans/:id/${action}`, wrap(async (req, res) => {
      res.json(await decideScan(String(req.params.id), action, { ...who(req), reason: req.body && req.body.reason }));
    }));
  }

  // The social deep-dive (D14): an operator uploads a company's Meta Business Suite export. Its body limit is set in
  // app.js (256 kB) before the API's 32 kB parser.
  r.post('/companies/:id/social', wrap(async (req, res) => {
    if (!status().enabled) throw new HttpError(409, 'PRESENCE_OFF', 'Presence scans are switched off on this server (SXC_PRESENCE).');
    const b = req.body || {};
    res.status(201).json(await runSocial({ companyId: String(req.params.id), csv: b.csv, followers: b.followers, through: b.through, ...who(req), read }));
  }));
  r.get('/social/:id', wrap(async (req, res) => { res.json(await getSocial(String(req.params.id))); }));
  for (const action of /** @type {const} */ (['approve', 'withdraw'])) {
    r.post(`/social/:id/${action}`, wrap(async (req, res) => {
      res.json(await decideSocial(String(req.params.id), action, { ...who(req), reason: req.body && req.body.reason }));
    }));
  }

  // Baselines a platform took before SimplexCore did (D37): what could be brought in, and bringing one in.
  r.get('/imports', wrap(async (_req, res) => { res.json(await listImports()); }));
  r.post('/imports/:tenant', wrap(async (req, res) => {
    res.status(201).json(await importBaseline(String(req.params.tenant), { ...who(req), replace: (req.body || {}).replace === true }));
  }));

  // Scans a platform asked for (D38): the ones still waiting or failed, and putting a failed one back in line.
  r.get('/requests', wrap(async (_req, res) => { res.json({ requests: await openRequests() }); }));
  r.post('/requests/:id/retry', wrap(async (req, res) => { res.json(await retryRequest(String(req.params.id), who(req))); }));

  // How often a business with a baseline is scanned again (D37).
  r.put('/companies/:id/schedule', wrap(async (req, res) => {
    res.json(await setSchedule(String(req.params.id), (req.body || {}).every, who(req)));
  }));

  // Scheduled rescans (D15): approve this company's without reading them first, or not.
  r.put('/companies/:id/auto-approve', wrap(async (req, res) => {
    res.json(await setAutoApprove(String(req.params.id), (req.body || {}).on, who(req)));
  }));

  r.put('/links/:product/:tenant', wrap(async (req, res) => {
    await linkTenant({ productKey: String(req.params.product), tenantId: String(req.params.tenant), companyId: String((req.body || {}).companyId || '') }, who(req));
    res.json({ ok: true });
  }));
  r.delete('/links/:product/:tenant', wrap(async (req, res) => {
    await unlinkTenant({ productKey: String(req.params.product), tenantId: String(req.params.tenant) }, who(req));
    res.json({ ok: true });
  }));

  return r;
}
