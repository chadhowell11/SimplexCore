// @ts-check
// The platform console: /api/console/*, platform administrators only, on console.<domain> only. Every change is audited.
import { Router } from 'express';
import { checkSlug } from '@simplexit/tenancy';
import { audit, changeDiff } from '../lib/audit.js';
import { platformQuery, platformTx } from '../lib/db.js';
import { domainsConfigured } from '../lib/domains.js';
import { emailConfigured, outbox } from '../lib/email.js';
import { env, jobsOn, release, urlOn } from '../lib/env.js';
import { HttpError, invalid, notFound, reading, writing } from '../lib/errors.js';
import { changeFeatures, F } from '../lib/features.js';
import { email, id, oneOf, text, timezone } from '../lib/logic/validate.js';
import { sendInvite } from '../lib/people.js';
import { TENANT_STATUSES } from '../lib/platform.js';
import { hostOf, tenants } from '../lib/registry.js';
import { stripe } from '../lib/stripe.js';
import { ensureLogin } from '../lib/supabase-auth.js';
import { counts } from '../lib/telemetry.js';
import { requirePlatformAdmin } from '../middleware/auth.js';

const OLD_ADDRESS_DAYS = 90;
/** @param {typeof platformQuery} q @param {string} slug @param {string | null} tenantId */
async function slugFree(q, slug, tenantId) {
  const c = checkSlug(slug);
  if (!c.ok) throw invalid(c.reason, 'slug');
  const used = (await q(`select 1 from platform.tenants where slug = $1 and id is distinct from $2 union all
    select 1 from platform.slug_redirects where old_slug = $1 and tenant_id is distinct from $2 and expires_at > now()`, [slug, tenantId])).rows[0];
  if (used) throw new HttpError(409, 'SLUG_TAKEN', `"${slug}" is in use, or was until recently. Choose another short name.`);
}

export function consoleRoutes() {
  const r = Router();
  r.use(requirePlatformAdmin);
  /** @param {any} req @param {string} tenantId @param {string} action @param {any} diff */
  const log = (req, tenantId, action, diff) => audit({ tenantId, userId: req.admin.id, table: 'platform.tenants', rowId: tenantId, action, diff });
  const one = async (/** @type {string} */ tid) => { const t = (await reading(platformQuery('select * from platform.tenants where id = $1', [id(tid)]))).rows[0]; if (!t) throw notFound(); return t; };

  r.get('/me', async (/** @type {any} */ req, res) => {
    const n = (await reading(platformQuery("select count(*)::int as n from platform.support_requests where status = 'sent'"))).rows[0].n;
    res.json({ email: req.admin.email, role: 'Platform administrator', open_requests: n });
  });

  r.get('/tenants', async (_req, res) => {
    const rows = (await reading(platformQuery(`select t.id, t.slug, t.name, t.status, t.plan, t.timezone, t.features, t.created_at,
      (select count(*)::int from public.memberships m where m.tenant_id = t.id) as people,
      (select coalesce(json_agg(json_build_object('host', d.host, 'status', d.status) order by d.created_at), '[]') from platform.tenant_domains d where d.tenant_id = t.id) as domains
      from platform.tenants t order by t.created_at desc`))).rows;
    res.json({ tenants: rows.map((t) => { const live = tenants().byId(t.id); return { ...t, features: F.effectiveFeatures(t), address: live ? urlOn(hostOf(live)) : null }; }),
      features: F.registry.map(({ key, label, requires }) => ({ key, label, requires })), statuses: TENANT_STATUSES });
  });
  r.post('/tenants', async (/** @type {any} */ req, res) => {
    const b = req.body || {};
    const name = text(b.name, 'name', 'A name', { max: 120 }), slug = String(b.slug || '').trim().toLowerCase();
    const owner = email(b.owner_email, 'owner_email'), ownerName = text(b.owner_name, 'owner_name', "The owner's name", { max: 80 }), tz = timezone(b.timezone);
    await slugFree((s, p) => reading(platformQuery(s, p)), slug, null);
    const userId = await ensureLogin(owner);
    const features = Object.fromEntries(F.startsOn().map((k) => [k, true]));
    const t = await writing(platformTx(async (q) => {
      const row = (await q('insert into platform.tenants (name, slug, timezone, features) values ($1, $2, $3, $4) returning id', [name, slug, tz, features])).rows[0];
      await q("insert into public.memberships (tenant_id, user_id, email, name, role) values ($1, $2, $3, $4, 'owner')", [row.id, userId, owner, ownerName]);
      return row;
    }));
    await log(req, t.id, 'tenant.create', { to: { name, slug, timezone: tz } });
    await tenants().refresh();
    const emailed = await sendInvite(t.id, owner).then(() => true, () => false);
    res.status(201).json({ id: t.id, emailed });
  });
  r.patch('/tenants/:id', async (/** @type {any} */ req, res) => {
    const before = await one(req.params.id), b = req.body || {};
    const next = { name: b.name === undefined ? before.name : text(b.name, 'name', 'A name', { max: 120 }),
      status: b.status === undefined ? before.status : oneOf(b.status, TENANT_STATUSES, 'status', 'The status'), slug: b.slug === undefined ? before.slug : String(b.slug).trim().toLowerCase() };
    await writing(platformTx(async (q) => {
      if (next.status === 'archived' && before.status !== 'archived') {
        const s = (await q('select status from platform.tenant_billing where tenant_id = $1', [before.id])).rows[0];
        if (s && !['canceled', 'incomplete_expired'].includes(s.status)) throw new HttpError(409, 'SUBSCRIPTION_OPEN', 'This tenant still has a subscription. Cancel it in Stripe first. Nothing was changed.');
      }
      if (next.slug !== before.slug) {
        await slugFree(q, next.slug, before.id);
        await q('delete from platform.slug_redirects where old_slug = $1', [next.slug]);
        await q('insert into platform.slug_redirects (old_slug, tenant_id, expires_at) values ($1, $2, now() + make_interval(days => $3)) on conflict (old_slug) do update set tenant_id = excluded.tenant_id, expires_at = excluded.expires_at', [before.slug, before.id, OLD_ADDRESS_DAYS]);
      }
      await q('update platform.tenants set name = $2, status = $3, slug = $4, updated_at = now() where id = $1', [before.id, next.name, next.status, next.slug]);
    }));
    await log(req, before.id, 'tenant.save', changeDiff(before, next, { only: ['name', 'status', 'slug'] }));
    await tenants().refresh();
    res.json({ ok: true });
  });
  r.patch('/tenants/:id/features', async (/** @type {any} */ req, res) => {
    const t = await one(req.params.id), set = req.body?.set || {};
    for (const [k, v] of Object.entries(set)) if (!F.KEYS.includes(k) || typeof v !== 'boolean') throw invalid(`Switches are on or off, and are: ${F.KEYS.join(', ')}.`);
    const c = changeFeatures(t.features, set, { cascade: req.body?.cascade === true });
    if (!c.ok) throw new HttpError(409, c.code, { message: c.code === 'FEATURE_REQUIRES' ? 'That needs another switch on first.' : 'Other switches need that one.', details: c.code === 'FEATURE_REQUIRES' ? c.missing : c.dependents });
    await writing(platformQuery('update platform.tenants set features = $2, updated_at = now() where id = $1', [t.id, c.next]));
    await log(req, t.id, 'features.set', { from: Object.fromEntries(c.changes.map((x) => [x.key, x.from])), to: Object.fromEntries(c.changes.map((x) => [x.key, x.to])) });
    await tenants().refresh();
    res.json({ ok: true, changes: c.changes });
  });

  r.get('/requests', async (_req, res) => {
    res.json({ requests: (await reading(platformQuery(`select r.id, r.kind, r.message, r.asker_name, r.asker_role, r.reply_to, r.page, r.status, r.created_at, t.name as tenant, coalesce(o.status, 'none') as email
      from platform.support_requests r join platform.tenants t on t.id = r.tenant_id left join platform.email_outbox o on o.id = r.outbox_id order by (r.status = 'sent') desc, r.created_at desc limit 200`))).rows });
  });
  r.patch('/requests/:id', async (/** @type {any} */ req, res) => {
    const status = oneOf(req.body?.status, ['sent', 'answered', 'closed'], 'status', 'The status');
    const was = await writing(platformTx(async (q) => {
      const x = (await q('select tenant_id, status from platform.support_requests where id = $1 for update', [id(req.params.id)])).rows[0];
      if (!x) throw notFound();
      await q('update platform.support_requests set status = $2, updated_at = now() where id = $1', [req.params.id, status]);
      return x;
    }));
    await audit({ tenantId: was.tenant_id, userId: req.admin.id, table: 'platform.support_requests', rowId: req.params.id, action: 'request.status', diff: { from: { status: was.status }, to: { status } } });
    res.json({ ok: true });
  });

  r.get('/activity', async (_req, res) => {
    res.json({ entries: (await reading(platformQuery(`select a.id, a.at, a.action, a.table_name, a.diff, t.name as tenant, coalesce(p.email, (select m.email from public.memberships m where m.user_id = a.user_id limit 1)) as who
      from platform.audit_log a left join platform.tenants t on t.id = a.tenant_id left join platform.platform_admins p on p.user_id = a.user_id order by a.id desc limit 100`))).rows });
  });

  // What is connected. "Not set up" is its own state, never "failed". Names of what's missing, never a value.
  r.get('/system', async (_req, res) => {
    const s = stripe.status();
    res.json({ release: release(), registry: tenants().status(), outbox: await reading(outbox.stats()), parts: [
      { name: 'Email', on: emailConfigured(), needs: 'EXC_RESEND_KEY and EXC_SENDING_DOMAIN' },
      { name: 'Bounce reports', on: !!env('resendWebhook'), needs: 'EXC_RESEND_WEBHOOK_SECRET' },
      { name: 'Requests emailed to you', on: !!env('supportEmail'), needs: 'EXC_SUPPORT_EMAIL' },
      { name: "Tenants' own domains", on: domainsConfigured(), needs: 'EXC_RENDER_HOST' },
      { name: 'Adding domains to Render automatically', on: !!(env('renderKey') && env('renderService')), needs: 'EXC_RENDER_API_KEY and EXC_RENDER_SERVICE_ID' },
      { name: 'Stripe, test mode', on: s.enabled && s.modes.test.configured && s.modes.test.webhook, needs: 'EXC_STRIPE_TEST_SECRET_KEY and EXC_STRIPE_TEST_WEBHOOK_SECRET' },
      { name: 'Stripe, live mode', on: s.enabled && s.modes.live.configured && s.modes.live.webhook, needs: 'EXC_STRIPE_LIVE_SECRET_KEY and EXC_STRIPE_LIVE_WEBHOOK_SECRET' },
      { name: 'Error tracking', on: !!env('sentryDsn'), needs: 'EXC_SENTRY_DSN' },
      { name: 'Visit counts to SimplexCore', on: counts().on, needs: 'EXC_CORE_URL and EXC_CORE_TRAFFIC_KEY' },
      { name: 'Background jobs', on: jobsOn(), needs: 'EXC_JOBS not set to off' },
    ] });
  });
  return r;
}
