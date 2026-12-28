// @ts-check
// A tenant's own admin: /api/admin/*. Tenant data goes through req.db, which can only see this tenant.
import { Router } from 'express';
import { audit, changeDiff } from '../lib/audit.js';
import { platformQuery } from '../lib/db.js';
import { addDomain, checkDomains, domainsConfigured, listDomains, makePrimary, removeDomain } from '../lib/domains.js';
import { emailConfigured, queueEmail } from '../lib/email.js';
import { env, urlOn } from '../lib/env.js';
import { notFound, reading, writing } from '../lib/errors.js';
import { effectiveFeatures, requireFeature } from '../lib/features.js';
import { articles } from '../lib/guide.js';
import { bool, colour, email, id, oneOf, text, timezone } from '../lib/logic/validate.js';
import { addPerson, changePerson, sendInvite } from '../lib/people.js';
import { PLATFORM, ROLES, roleAtLeast } from '../lib/platform.js';
import { hostOf, tenants } from '../lib/registry.js';
import { asCounted, counts } from '../lib/telemetry.js';
import { requireMember } from '../middleware/auth.js';

const staff = requireMember('staff'), manager = requireMember('manager');

export function adminRoutes() {
  const r = Router();

  r.get('/me', staff, (/** @type {any} */ req, res) => {
    const { name, email: address, role } = req.member;
    res.json({ name, email: address, role, features: effectiveFeatures(req.tenant), platform: PLATFORM.name });
  });
  // Which admin pages get used, by role, never by whom.
  r.post('/opened', staff, (/** @type {any} */ req, res) => { counts().adminPage(asCounted(req.tenant), req.member.role, String(req.body?.page || '')); res.json({ ok: true }); });

  r.get('/overview', staff, async (/** @type {any} */ req, res) => {
    const c = (await reading(req.db.query(`select (select count(*)::int from public.memberships) as people,
      (select count(*)::int from public.updates) as updates, (select count(*)::int from public.updates where published) as published`))).rows[0];
    res.json({ ...c, status: req.tenant.status, address: urlOn(hostOf(req.tenant)) });
  });

  // ---- the example feature: updates ----
  const updates = requireFeature('updates');
  const update = (/** @type {any} */ b) => [text(b?.title, 'title', 'A title', { max: 120 }), text(b?.body, 'body', 'The text', { max: 4000, required: false }), bool(b?.published, 'published', 'Published')];
  const saved = (/** @type {any} */ req) => counts().adminAction(asCounted(req.tenant), req.member.role, 'update_saved');
  r.get('/updates', staff, updates, async (/** @type {any} */ req, res) => {
    res.json({ updates: (await reading(req.db.query('select id, title, body, published, created_at, updated_at from public.updates order by created_at desc limit 200'))).rows });
  });
  r.post('/updates', staff, updates, async (/** @type {any} */ req, res) => {
    const out = await writing(req.db.query('insert into public.updates (tenant_id, title, body, published) values (platform.current_tenant(), $1, $2, $3) returning id', update(req.body)));
    saved(req);
    res.status(201).json(out.rows[0]);
  });
  r.patch('/updates/:id', staff, updates, async (/** @type {any} */ req, res) => {
    const out = await writing(req.db.query('update public.updates set title = $2, body = $3, published = $4, updated_at = now() where id = $1', [id(req.params.id), ...update(req.body)]));
    if (!out.rowCount) throw notFound();
    saved(req);
    res.json({ ok: true });
  });
  r.delete('/updates/:id', manager, updates, async (/** @type {any} */ req, res) => {
    if (!(await writing(req.db.query('delete from public.updates where id = $1', [id(req.params.id)]))).rowCount) throw notFound();
    res.json({ ok: true });
  });

  // ---- people ----
  r.get('/people', manager, async (/** @type {any} */ req, res) => {
    res.json({ people: (await reading(req.db.query('select id, name, email, role, created_at from public.memberships order by platform.member_rank(role) desc, name, email'))).rows, email_ready: emailConfigured() });
  });
  r.post('/people', manager, async (/** @type {any} */ req, res) => {
    const p = { email: email(req.body?.email), name: text(req.body?.name, 'name', 'A name', { max: 80 }), role: oneOf(req.body?.role, ROLES, 'role', 'The role') };
    const out = await writing(addPerson(req.db, p));
    counts().adminAction(asCounted(req.tenant), req.member.role, 'person_added');
    res.status(201).json(out);
  });
  r.patch('/people/:id', manager, async (/** @type {any} */ req, res) => { await writing(changePerson(req.db, id(req.params.id), oneOf(req.body?.role, ROLES, 'role', 'The role'))); res.json({ ok: true }); });
  r.delete('/people/:id', manager, async (/** @type {any} */ req, res) => { await writing(changePerson(req.db, id(req.params.id), null)); res.json({ ok: true }); });
  r.post('/people/:id/invite', manager, async (/** @type {any} */ req, res) => {
    const p = (await reading(req.db.query('select email from public.memberships where id = $1', [id(req.params.id)]))).rows[0];
    if (!p) throw notFound();
    await writing(sendInvite(req.tenant.id, p.email));
    res.json({ ok: true });
  });

  // ---- web address ----
  const own = requireFeature('own_domain');
  const domainAudit = (/** @type {any} */ req, /** @type {string} */ action, /** @type {any} */ diff) => audit({ tenantId: req.tenant.id, userId: req.member.userId, table: 'platform.tenant_domains', rowId: req.params.id || null, action, diff });
  r.get('/domains', manager, own, async (/** @type {any} */ req, res) => res.json({ ready: domainsConfigured(), instant: req.tenant.instantHost, domains: await reading(listDomains(req.tenant.id)) }));
  r.post('/domains', manager, own, async (/** @type {any} */ req, res) => {
    const newId = await writing(addDomain(req.tenant.id, req.body?.host));
    await domainAudit(req, 'domain.add', { to: { host: String(req.body.host) } });
    res.status(201).json({ id: newId });
  });
  r.post('/domains/check', manager, own, async (/** @type {any} */ req, res) => { await writing(checkDomains({ tenantId: req.tenant.id })); res.json({ domains: await reading(listDomains(req.tenant.id)) }); });
  r.post('/domains/:id/primary', manager, own, async (/** @type {any} */ req, res) => { await writing(makePrimary(req.tenant.id, id(req.params.id))); await domainAudit(req, 'domain.primary', {}); res.json({ ok: true }); });
  r.delete('/domains/:id', manager, own, async (/** @type {any} */ req, res) => { await writing(removeDomain(req.tenant.id, id(req.params.id))); await domainAudit(req, 'domain.remove', {}); res.json({ ok: true }); });

  // ---- settings ----
  const FIELDS = ['name', 'timezone', 'accent', 'reply_to'];
  const settings = async (/** @type {any} */ req) => (await reading(platformQuery('select name, timezone, accent, reply_to from platform.tenants where id = $1', [req.tenant.id]))).rows[0];
  r.get('/settings', manager, async (/** @type {any} */ req, res) => res.json(await settings(req)));
  r.patch('/settings', manager, async (/** @type {any} */ req, res) => {
    const b = req.body || {}, before = await settings(req);
    const next = { name: text(b.name, 'name', 'A name', { max: 120 }), timezone: timezone(b.timezone), accent: colour(b.accent), reply_to: b.reply_to ? email(b.reply_to, 'reply_to') : null };
    await writing(platformQuery('update platform.tenants set name = $2, timezone = $3, accent = $4, reply_to = $5, updated_at = now() where id = $1', [req.tenant.id, next.name, next.timezone, next.accent, next.reply_to]));
    await audit({ tenantId: req.tenant.id, userId: req.member.userId, table: 'platform.tenants', rowId: req.tenant.id, action: 'settings.save', diff: changeDiff(before, next, { only: FIELDS }) });
    await tenants().refresh();
    res.json(next);
  });

  // ---- guide, and Ask <platform> ----
  r.get('/guide', staff, (/** @type {any} */ req, res) => {
    const on = effectiveFeatures(req.tenant);
    res.json({ articles: articles(req.tenant.name).filter((a) => (!a.feature || on[a.feature]) && roleAtLeast(req.member.role, a.roles || 'staff')).map(({ key, title, blocks }) => ({ key, title, blocks })) });
  });
  r.get('/ask', manager, async (/** @type {any} */ req, res) => {
    const mine = req.member.role === 'owner' ? null : req.member.userId; // a manager sees their own, an owner everyone's
    res.json({ requests: (await reading(platformQuery('select id, kind, message, asker_name, status, created_at from platform.support_requests where tenant_id = $1 and ($2::uuid is null or user_id = $2) order by created_at desc limit 100', [req.tenant.id, mine]))).rows });
  });
  r.post('/ask', manager, async (/** @type {any} */ req, res) => {
    const b = req.body || {}, m = req.member;
    const kind = oneOf(b.kind, ['question', 'request', 'problem'], 'kind', 'The kind'), message = text(b.message, 'message', 'A message', { max: 4000 });
    const replyTo = email(b.reply_to, 'reply_to'), page = /^\/[\w/-]{0,120}$/.test(String(b.page || '')) ? b.page : null; // a path only, never its query
    const asker = m.name || m.email;
    // Saved first, then emailed: a failed email never loses a request, and the console marks it "Not emailed".
    const row = (await writing(platformQuery('insert into platform.support_requests (tenant_id, user_id, asker_name, asker_role, reply_to, kind, message, page) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id', [req.tenant.id, m.userId, asker, m.role, replyTo, kind, message, page]))).rows[0];
    const to = env('supportEmail');
    if (to) {
      try {
        const outboxId = await queueEmail({ tenantId: req.tenant.id, to, template: 'support_request', data: { kind, message, asker, role: m.role, replyTo, page } });
        await platformQuery('update platform.support_requests set outbox_id = $2 where id = $1', [row.id, outboxId]);
      } catch (e) { console.error('support request not emailed:', /** @type {Error} */ (e).message); }
    }
    res.status(201).json(row);
  });
  return r;
}
