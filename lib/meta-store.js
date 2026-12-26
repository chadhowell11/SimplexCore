// @ts-check
// Connections and posts for the Meta app (D31): the rows, and the rules about them. lib/meta.js does the talking to Meta.
//
// - A connection counts only once the platform confirms it. Meta sends the browser back to us, we send it back to the
//   platform with a one-time code, and the platform's server hands us that code for the tenant the person is signed in
//   to. So nobody can be tricked into connecting their Page to somebody else's account.
// - A post is claimed under the platform's own id before anything is sent, so a retry never posts twice. When Meta gave
//   no clear answer to the call that makes it public, the state is 'unknown' and it is never sent again by itself.
import { createHash, randomBytes } from 'node:crypto';
import { corePool } from './db.js';
import { HttpError } from './errors.js';
import { ENV, metaApp, metaAppNames, metaMissing, metaOn, metaSealKey } from './env.js';
import { openSecret, sealSecret } from './auth/totp.js';
import * as meta from './meta.js';
import { SEND_AGAIN, WORDS_MAX, fingerprint } from './logic/meta-post.js';

export const CONNECT_MS = 10 * 60_000;
/** After a tenant leaves, its post history goes within the 90 days the privacy policy promises. */
export const KEEP_AFTER_LEAVING_DAYS = 85;
export const TENANT_GONE_DAYS = 30;
const CHECK_EVERY_DAYS = 7;
const STUCK_MINUTES = 5;
/** Instagram expires media it was handed after 24 hours; past this we stop waiting and say so. */
const PROCESSING_GIVE_UP_MS = 2 * 3_600_000;
const SCHEDULE_GIVE_UP_MS = 3 * 86_400_000;

const q = (/** @type {string} */ sql, /** @type {any[]} */ params = []) => corePool().query(sql, params).then((r) => r.rows);
const hash = (/** @type {string} */ s) => createHash('sha256').update(s).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const sealKey = () => { const k = metaSealKey(); if (!k) throw new HttpError(503, 'META_NOT_CONFIGURED', `Facebook isn't ready to connect yet: ${ENV.metaSealKey} is not set.`); return k; };
const seal = (/** @type {string} */ s) => sealSecret(s, sealKey());
const open = (/** @type {string} */ s) => openSecret(s, sealKey());
const isMeta = (/** @type {unknown} */ e) => e instanceof meta.GraphFailure;

/** The app this platform connects through, ready to use, or the reason it isn't. @param {string} product */
function readyApp(product) {
  const app = metaApp(product), missing = metaMissing();
  if (!app) throw new HttpError(503, 'META_NOT_CONFIGURED', `Facebook isn't ready to connect yet: no Meta app is set for this platform (${metaAppNames(product).id} or ${ENV.metaAppId}, each with its secret).`);
  if (missing.length) throw new HttpError(503, 'META_NOT_CONFIGURED', `Facebook isn't ready to connect yet: ${missing.join(', ')} is not set.`);
  return app;
}
/** A connection belongs to the app that made it: after a platform moves to another app, it has to connect again. @param {any} c */
const appOf = (c) => { const a = metaApp(c.product_key); return a && a.id === c.app_id ? a : null; };
const MOVED = 'This platform\'s Facebook connection was renewed on our side. Connect Facebook again.';

/* ---------------- connecting ---------------- */

/** A tenant's own live address, or null. @param {string} product @param {string} tenant @param {unknown} url */
async function returnAddress(product, tenant, url) {
  let u; try { u = new URL(String(url)); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash || u.href.length > 1000) return null;
  // Its own working domain, or <slug>.<platform's domain>: TatamiWay and MorphSight answer there without a domain row (D43, D44).
  const ok = await q(`select 1 from core.domains d join core.tenants t using (product_key, tenant_id)
      where d.product_key = $1 and d.tenant_id = $2 and d.host = $3 and d.state = 'active' and d.gone_at is null and t.gone_at is null
    union all
    select 1 from core.tenants t join core.products p on p.key = t.product_key
      where t.product_key = $1 and t.tenant_id = $2 and t.gone_at is null and t.slug ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'
        and $3 = t.slug || '.' || substring(p.base_url from '^https?://(?:www\\.)?([^/:]+)')`, [product, tenant, u.hostname]);
  return ok.length ? u.toString() : null;
}

/** Start connecting: the address to send the person's browser to. Works once, for ten minutes. @param {string} product @param {string} tenant @param {unknown} returnUrl */
export async function startConnect(product, tenant, returnUrl) {
  const app = readyApp(product);
  const back = await returnAddress(product, tenant, returnUrl);
  if (!back) throw new HttpError(400, 'RETURN_URL', 'return_url must be an https address at one of this tenant\'s own live domains, or its address on the platform, as SimplexCore last read them.');
  const state = token(), expires = new Date(Date.now() + CONNECT_MS);
  await q('insert into core.meta_connects (product_key, tenant_id, state_hash, return_url, expires_at, app_id) values ($1, $2, $3, $4, $5, $6)', [product, tenant, hash(state), back, expires, app.id]);
  return { url: meta.authorizeUrl(app, state), expires_at: expires.toISOString() };
}

/**
 * The browser is back from Meta. Answers where to send it next, or null when the state isn't one of ours, was used, or
 * ran out. Only fixed words travel in the address: never a token, Meta's code or Meta's own message.
 * @param {{ state: unknown, code: unknown, error: unknown }} r @returns {Promise<string | null>}
 */
export async function finishConnect({ state, code, error }) {
  if (typeof state !== 'string' || !state) return null;
  const c = (await q('update core.meta_connects set used_at = now() where state_hash = $1 and used_at is null and expires_at > now() returning *', [hash(state)]))[0];
  if (!c) return null;
  const back = (/** @type {Record<string, string>} */ p) => { const u = new URL(c.return_url); for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v); return u.toString(); };
  if (error) return back({ meta: 'cancelled' });
  const app = appOf(c);
  if (!app || typeof code !== 'string' || !code || code.length > 4000) return back({ meta: 'failed' });
  try {
    const x = await meta.exchangeCode(app, code);
    const confirm = token();
    await q('update core.meta_connects set confirm_hash = $2, fb_user_id = $3, user_token_enc = $4, expires_at = $5 where id = $1', [c.id, hash(confirm), x.fbUserId, seal(x.userToken), new Date(Date.now() + CONNECT_MS)]);
    return back({ meta: 'confirm', meta_code: confirm });
  } catch (e) {
    if (!isMeta(e)) throw e;
    console.error(`[meta] connect failed for ${c.product_key}: ${/** @type {Error} */ (e).message}`);
    return back({ meta: 'failed' });
  }
}

/**
 * The platform confirms that the person who came back is signed in to this tenant. A Page chosen before is kept when
 * this person can still post to it. @param {string} product @param {string} tenant @param {unknown} code
 */
export async function confirmConnect(product, tenant, code) {
  const c = typeof code === 'string' && code ? (await q('select * from core.meta_connects where confirm_hash = $1 and product_key = $2 and tenant_id = $3 and expires_at > now()', [hash(code), product, tenant]))[0] : null;
  if (!c) throw new HttpError(409, 'CONNECT_EXPIRED', 'This connection was already used or has run out. Press Connect Facebook again.');
  const app = appOf(c);
  if (!app) throw new HttpError(409, 'RECONNECT', MOVED);
  const before = (await q('select app_id, fb_user_id, page_id from core.meta_connections where product_key = $1 and tenant_id = $2', [product, tenant]))[0];
  const page = before && before.page_id ? (await pagesOf(app, open(c.user_token_enc))).find((p) => p.id === before.page_id) : null;
  const client = await corePool().connect();
  try {
    await client.query('begin');
    const used = await client.query('delete from core.meta_connects where id = $1 returning 1', [c.id]);
    if (!used.rows.length) throw new HttpError(409, 'CONNECT_EXPIRED', 'This connection was already used or has run out. Press Connect Facebook again.');
    await client.query('delete from core.meta_connections where product_key = $1 and tenant_id = $2', [product, tenant]);
    await client.query(`insert into core.meta_connections (product_key, tenant_id, app_id, fb_user_id, user_token_enc, state, page_id, page_name, page_token_enc, ig_id, ig_username)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`, [product, tenant, app.id, c.fb_user_id, c.user_token_enc, page ? 'connected' : 'choose_page', ...pageColumns(page)]);
    await client.query('update core.meta_posts set left_at = null where product_key = $1 and tenant_id = $2', [product, tenant]);
    await client.query('commit');
  } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  if (before) await letGo(before.app_id, before.fb_user_id);
  return connection(product, tenant);
}
/** @param {Awaited<ReturnType<typeof meta.metaPages>>[number] | null | undefined} p */
const pageColumns = (p) => (p ? [p.id, p.name, seal(p.token), p.instagram && p.instagram.id, p.instagram && p.instagram.username] : [null, null, null, null, null]);

/** @param {import('./env.js').MetaApp} app @param {string} userToken */
async function pagesOf(app, userToken) {
  try { return await meta.metaPages(app, userToken); } catch (e) {
    if (!isMeta(e)) throw e;
    const f = /** @type {meta.GraphFailure} */ (e);
    if (f.kind === 'token') throw new HttpError(409, 'RECONNECT', 'Facebook asks for this connection to be made again before a Page can be chosen. Connect Facebook again.');
    throw new HttpError(502, 'META_UNREACHABLE', `The Pages couldn't be read. ${f.detail}`);
  }
}

/** The connection's row, or a 409 saying there is none. @param {string} product @param {string} tenant */
async function rowOf(product, tenant) {
  const c = (await q('select * from core.meta_connections where product_key = $1 and tenant_id = $2', [product, tenant]))[0];
  if (!c) throw new HttpError(409, 'NOT_CONNECTED', 'Facebook isn\'t connected.');
  return c;
}
/** What a platform may know of a connection: never a token, nor who connected it. @param {string} product @param {string} tenant */
export async function connection(product, tenant) {
  const c = (await q('select * from core.meta_connections where product_key = $1 and tenant_id = $2', [product, tenant]))[0];
  if (!c) return { state: 'none', page: null, instagram: null, problem: null, connected_at: null };
  const moved = !appOf(c);
  return { state: moved ? 'reconnect' : c.state, page: c.page_id ? { id: c.page_id, name: c.page_name } : null, instagram: c.ig_id ? { username: c.ig_username } : null,
    problem: moved ? MOVED : c.problem, connected_at: c.connected_at };
}
/** @param {string} product @param {string} tenant */
export async function listPages(product, tenant) {
  const c = await rowOf(product, tenant), app = appOf(c);
  if (!app) throw new HttpError(409, 'RECONNECT', MOVED);
  return (await pagesOf(app, open(c.user_token_enc))).map((p) => ({ id: p.id, name: p.name, instagram: p.instagram ? { username: p.instagram.username } : null, chosen: p.id === c.page_id }));
}
/** @param {string} product @param {string} tenant @param {unknown} pageId */
export async function choosePage(product, tenant, pageId) {
  const c = await rowOf(product, tenant), app = appOf(c);
  if (!app) throw new HttpError(409, 'RECONNECT', MOVED);
  const page = (await pagesOf(app, open(c.user_token_enc))).find((p) => p.id === pageId);
  if (!page) throw new HttpError(400, 'NO_SUCH_PAGE', 'page_id must be one of the Pages this connection can post to.');
  await q(`update core.meta_connections set state = 'connected', problem = null, checked_at = now(), page_id = $3, page_name = $4, page_token_enc = $5, ig_id = $6, ig_username = $7
    where product_key = $1 and tenant_id = $2`, [product, tenant, ...pageColumns(page)]);
  return connection(product, tenant);
}

/** Ask Meta whether the chosen Page's connection still works. Only a clear "no longer" changes its state. @param {any} c */
async function check(c) {
  const app = appOf(c);
  await q('update core.meta_connections set checked_at = now() where product_key = $1 and tenant_id = $2', [c.product_key, c.tenant_id]);
  if (!app || c.state !== 'connected') return;
  try { await meta.checkPage(app, c.page_id, open(c.page_token_enc)); } catch (e) {
    if (!isMeta(e)) throw e;
    if (/** @type {meta.GraphFailure} */ (e).kind === 'token') await needsReconnect(c, /** @type {Error} */ (e).message);
  }
}
/** Only the connection that was tried: one made again meanwhile is left alone. @param {any} c @param {string} problem */
const needsReconnect = (c, problem) => q(`update core.meta_connections set state = 'reconnect', problem = $4 where product_key = $1 and tenant_id = $2 and user_token_enc = $3`,
  [c.product_key, c.tenant_id, c.user_token_enc, problem]);
/** @param {string} product @param {string} tenant */
export async function checkConnection(product, tenant) { await check(await rowOf(product, tenant)); return connection(product, tenant); }

/**
 * Meta's permissions are one per person and app, so they are taken back only when no other tenant relies on the same
 * person. Best effort: our own copy is already gone. @param {string} appId @param {string} fbUserId @returns {Promise<boolean>}
 */
async function letGo(appId, fbUserId) {
  if (!fbUserId || (await q('select 1 from core.meta_connections where app_id = $1 and fb_user_id = $2', [appId, fbUserId])).length) return false;
  const app = (await q('select key from core.products')).map((p) => metaApp(p.key)).find((a) => a && a.id === appId);
  if (!app) return false;
  try { await meta.revoke(app, fbUserId); return true; } catch (e) { if (!isMeta(e)) throw e; return false; }
}
/** Disconnect: the tokens are deleted at once. @param {string} product @param {string} tenant */
export async function disconnect(product, tenant) {
  const c = (await q(`with gone as (delete from core.meta_connections where product_key = $1 and tenant_id = $2 returning app_id, fb_user_id, page_name),
      left_posts as (update core.meta_posts set left_at = now() where product_key = $1 and tenant_id = $2 and exists (select 1 from gone))
    select * from gone`, [product, tenant]))[0];
  return { disconnected: !!c, page_name: c ? c.page_name : null, removed_on_meta: c ? await letGo(c.app_id, c.fb_user_id) : false };
}

/* ---------------- Meta's own calls back ---------------- */

/** Which of our apps signed this, and who it is about. @param {unknown} signed */
export async function whoSigned(signed) {
  const apps = new Map((await q('select key from core.products')).map((p) => metaApp(p.key)).filter((a) => !!a).map((a) => [/** @type {any} */ (a).id, a]));
  for (const app of apps.values()) { const p = meta.parseSignedRequest(/** @type {any} */ (app), signed); if (p) return { appId: /** @type {any} */ (app).id, fbUserId: p.user_id }; }
  return null;
}
/**
 * This person removed the app, or asked for their data to be deleted: forget every connection made through them, on
 * every platform. Deleting also removes the history of their posts now, rather than after the usual time.
 * @param {{ appId: string, fbUserId: string }} who @param {{ history: boolean }} o @returns {Promise<{ code: string | null, connections: number }>}
 */
export async function forgetPerson({ appId, fbUserId }, { history }) {
  const client = await corePool().connect();
  try {
    await client.query('begin');
    await client.query('delete from core.meta_connects where app_id = $1 and fb_user_id = $2', [appId, fbUserId]);
    const gone = await client.query('delete from core.meta_connections where app_id = $1 and fb_user_id = $2 returning product_key, tenant_id', [appId, fbUserId]);
    for (const c of gone.rows) await client.query('update core.meta_posts set left_at = now() where product_key = $1 and tenant_id = $2', [c.product_key, c.tenant_id]);
    let code = null;
    if (history) {
      const posts = await client.query('delete from core.meta_posts where app_id = $1 and fb_user_id = $2', [appId, fbUserId]);
      code = randomBytes(18).toString('base64url');
      await client.query('insert into core.meta_deletions (code, connections, posts) values ($1, $2, $3)', [code, gone.rows.length, posts.rowCount]);
    }
    await client.query('commit');
    return { code, connections: gone.rows.length };
  } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
}
/** @param {string} code */
export async function deletion(code) {
  return /^[A-Za-z0-9_-]{16,64}$/.test(code) ? (await q('select code, done_at from core.meta_deletions where code = $1', [code]))[0] || null : null;
}

/* ---------------- posts ---------------- */

/** @param {any} p */
const postView = (p) => ({ ref: p.ref, place: p.place, kind: p.kind, state: p.state, detail: p.detail, permalink: p.permalink, scheduled_for: p.scheduled_for, can_send_again: SEND_AGAIN.includes(p.state), updated_at: p.updated_at });
/** @param {string} product @param {string} tenant @param {string} ref */
const postRow = async (product, tenant, ref) => (await q('select * from core.meta_posts where product_key = $1 and tenant_id = $2 and ref = $3', [product, tenant, ref]))[0] || null;

/**
 * Move a post on, only from the state it is expected to be in. @param {any} p @param {string} from
 * @param {{ state: string, detail?: string | null, container_id?: string, meta_post_id?: string, permalink?: string | null, next_check_at?: Date | null }} to
 */
async function move(p, from, to) {
  const row = (await q(`update core.meta_posts set state = $5, detail = $6, container_id = coalesce($7, container_id), meta_post_id = coalesce($8, meta_post_id),
      permalink = coalesce($9, permalink), next_check_at = $10, updated_at = now()
    where product_key = $1 and tenant_id = $2 and ref = $3 and state = $4 returning *`,
  [p.product_key, p.tenant_id, p.ref, from, to.state, to.detail || null, to.container_id || null, to.meta_post_id || null, to.permalink || null, to.next_check_at || null]))[0];
  return row || postRow(p.product_key, p.tenant_id, p.ref);
}
/** What a failure means before the public call (nothing went out) or in it. @param {any} c @param {unknown} e @param {boolean} wasPublic */
async function outcomeOf(c, e, wasPublic) {
  if (!isMeta(e)) throw e;
  const f = /** @type {meta.GraphFailure} */ (e);
  if (f.kind === 'token') { await needsReconnect(c, f.detail); return { state: 'reconnect', detail: f.detail }; }
  if (f.kind !== 'unsure') return { state: 'refused', detail: f.detail };
  return wasPublic ? { state: 'unknown', detail: `${f.detail} It may or may not have been posted. Look at the Page before sending it again as a new post.` }
    : { state: 'not_sent', detail: `${f.detail} Nothing was posted. It is safe to send again.` };
}

/**
 * Send one approved post. @param {string} product @param {string} tenant @param {import('./logic/meta-post.js').Post} post
 * @param {{ waitMs?: number, pollMs?: number }} [o] how long to stay with Instagram while it prepares the media
 */
export async function publish(product, tenant, post, { waitMs = 15_000, pollMs = 2_500 } = {}) {
  const print = fingerprint(post);
  const had = await postRow(product, tenant, post.ref);
  if (had && !SEND_AGAIN.includes(had.state)) return again(had, print);
  const c = await rowOf(product, tenant), app = appOf(c);
  if (!app || c.state === 'reconnect') throw new HttpError(409, 'RECONNECT', !app ? MOVED : 'Facebook needs to be connected again. Nothing was sent.');
  if (c.state !== 'connected') throw new HttpError(409, 'CHOOSE_PAGE', 'Choose which Facebook Page to post to first. Nothing was sent.');
  if (post.place === 'instagram' && !c.ig_id) throw new HttpError(409, 'NO_INSTAGRAM', 'This Facebook Page has no Instagram business account linked to it. Nothing was sent.');
  const pageToken = open(c.page_token_enc);
  let p = (await q(`insert into core.meta_posts as m (product_key, tenant_id, ref, fingerprint, place, kind, state, page_id, app_id, fb_user_id, scheduled_for)
      values ($1, $2, $3, $4, $5, $6, 'sending', $7, $8, $9, $10)
    on conflict (product_key, tenant_id, ref) do update set fingerprint = excluded.fingerprint, place = excluded.place, kind = excluded.kind, state = 'sending', detail = null, page_id = excluded.page_id,
      app_id = excluded.app_id, fb_user_id = excluded.fb_user_id, scheduled_for = excluded.scheduled_for, container_id = null, meta_post_id = null, permalink = null, next_check_at = null, updated_at = now()
      where m.state = any($11::text[]) returning *`,
  [product, tenant, post.ref, print, post.place, post.kind, c.page_id, app.id, c.fb_user_id, post.scheduledFor, SEND_AGAIN]))[0];
  if (!p) return again(await postRow(product, tenant, post.ref), print); // another request claimed it first

  if (post.place === 'facebook') {
    let send; try { send = await meta.prepareFacebook(app, { pageId: c.page_id, token: pageToken }, post); } catch (e) { return seen(await move(p, 'sending', await outcomeOf(c, e, false))); }
    let r; try { r = await send(); } catch (e) { return seen(await move(p, 'sending', await outcomeOf(c, e, true))); }
    const state = post.when === 'draft' ? 'draft' : post.when === 'schedule' ? 'scheduled' : 'posted';
    return seen(await recorded(() => move(p, 'sending', { state, meta_post_id: r.postId, permalink: r.permalink, next_check_at: post.scheduledFor ? new Date(post.scheduledFor.getTime() + 120_000) : null })));
  }
  let container; try { container = await meta.prepareInstagram(app, { igId: c.ig_id, token: pageToken }, post); } catch (e) { return seen(await move(p, 'sending', await outcomeOf(c, e, false))); }
  p = await move(p, 'sending', { state: 'processing', container_id: container, next_check_at: new Date(Date.now() + 30_000) });
  for (const until = Date.now() + waitMs; ;) {
    p = await advance(p);
    if (p.state !== 'processing' || Date.now() + pollMs > until) return seen(p);
    await new Promise((r) => setTimeout(r, pollMs));
  }
}
const seen = (/** @type {any} */ p) => ({ repeat: false, post: postView(p) });
/** @param {any} p @param {string} print */
function again(p, print) {
  if (p.fingerprint !== print) throw new HttpError(409, 'REF_USED', 'This ref was already used for a different post. Nothing was sent.');
  return { repeat: true, post: postView(p) };
}
/** Meta said yes; if our own record of that fails, never say "nothing was saved". @template T @param {() => Promise<T>} fn */
async function recorded(fn) {
  try { return await fn(); } catch (e) {
    console.error('[meta] posted, but the outcome could not be recorded:', /** @type {Error} */ (e).message);
    throw new HttpError(503, 'POSTED_NOT_RECORDED', 'It was sent to Meta, but SimplexCore couldn\'t record that. Look at the Page before sending it again.');
  }
}

/** One step for a post that is waiting on Meta: Instagram's preparation, a scheduled time, or an answer we never got. @param {any} p */
async function advance(p) {
  const c = (await q('select * from core.meta_connections where product_key = $1 and tenant_id = $2', [p.product_key, p.tenant_id]))[0];
  const app = c && appOf(c), later = (/** @type {number} */ ms) => new Date(Date.now() + ms);
  const usable = app && c.state === 'connected' && c.page_id === p.page_id;
  const age = Date.now() - new Date(p.state === 'scheduled' ? p.scheduled_for : p.updated_at).getTime();

  if (p.state === 'scheduled') {
    if (age < 0) return p;
    let out = false;
    try { out = !!usable && await meta.isPublished(app, p.meta_post_id, open(c.page_token_enc), p.kind === 'video'); } catch (e) { if (!isMeta(e)) throw e; }
    if (out) return move(p, 'scheduled', { state: 'posted' });
    if (age > SCHEDULE_GIVE_UP_MS) return move(p, 'scheduled', { state: 'unknown', detail: 'Its time has passed and Meta never confirmed that it went out. Look at the Page.' });
    await q('update core.meta_posts set next_check_at = $4 where product_key = $1 and tenant_id = $2 and ref = $3', [p.product_key, p.tenant_id, p.ref, later(15 * 60_000)]);
    return p;
  }
  if (!p.container_id || (p.state !== 'processing' && p.state !== 'unknown')) return p;
  if (!usable) return p.state === 'processing' ? move(p, 'processing', { state: 'not_sent', detail: 'Facebook was disconnected before Instagram was ready. Nothing was posted.' }) : p;
  const pageToken = open(c.page_token_enc);
  let status; try { status = await meta.instagramStatus(app, p.container_id, pageToken); } catch (e) {
    if (!isMeta(e)) throw e;
    status = /** @type {meta.GraphFailure} */ (e).kind === 'token' ? 'TOKEN' : 'UNREAD';
    if (status === 'TOKEN') await needsReconnect(c, /** @type {Error} */ (e).message);
  }
  if (status === 'PUBLISHED') return move(p, p.state, { state: 'posted' });
  if (p.state === 'unknown') return p; // never published again by itself
  if (status === 'TOKEN') return move(p, 'processing', { state: 'reconnect', detail: 'Facebook no longer accepts this connection. Nothing was posted.' });
  if (status === 'ERROR') return move(p, 'processing', { state: 'refused', detail: 'Instagram couldn\'t use this photo or video. Photos must be JPEG, and videos must follow Instagram\'s limits. Nothing was posted.' });
  if (status === 'EXPIRED' || Date.now() - new Date(p.updated_at).getTime() > PROCESSING_GIVE_UP_MS) return move(p, 'processing', { state: 'not_sent', detail: 'Instagram never finished preparing it. Nothing was posted. It is safe to send again.' });
  if (status !== 'FINISHED') {
    await q('update core.meta_posts set next_check_at = $4 where product_key = $1 and tenant_id = $2 and ref = $3 and state = \'processing\'', [p.product_key, p.tenant_id, p.ref, later(30_000)]);
    return p;
  }
  // Ready. Taking the row from 'processing' to 'sending' is the claim: only one caller gets to publish it.
  const mine = (await q(`update core.meta_posts set state = 'sending', next_check_at = null, updated_at = now() where product_key = $1 and tenant_id = $2 and ref = $3 and state = 'processing' returning *`, [p.product_key, p.tenant_id, p.ref]))[0];
  if (!mine) return postRow(p.product_key, p.tenant_id, p.ref);
  let r; try { r = await meta.publishInstagram(app, { igId: c.ig_id, token: pageToken }, p.container_id); } catch (e) { return move(mine, 'sending', await outcomeOf(c, e, true)); }
  return recorded(() => move(mine, 'sending', { state: 'posted', meta_post_id: r.postId, permalink: r.permalink }));
}

/** @param {string} product @param {string} tenant @param {string} ref */
async function known(product, tenant, ref) {
  const p = await postRow(product, tenant, ref);
  if (!p) throw new HttpError(404, 'NO_SUCH_POST', 'There is no post with that ref.');
  return p;
}
/** @param {string} product @param {string} tenant @param {string} ref */
export async function readPostState(product, tenant, ref) { return postView(await advance(await known(product, tenant, ref))); }

/** What Meta lets us change afterwards: a Facebook post or video we made. @param {string} product @param {string} tenant @param {string} ref */
async function changeable(product, tenant, ref) {
  const p = await known(product, tenant, ref);
  if (p.place !== 'facebook') throw new HttpError(409, 'CANT_CHANGE', 'Instagram posts can only be changed or deleted in the Instagram app.');
  if (!['posted', 'draft', 'scheduled'].includes(p.state)) throw new HttpError(409, 'CANT_CHANGE', 'Only a post that is on Facebook can be changed or deleted.');
  const c = await rowOf(product, tenant), app = appOf(c);
  if (!app || c.state !== 'connected' || c.page_id !== p.page_id) throw new HttpError(409, 'RECONNECT', 'This post is on a Page that isn\'t connected now. Change it on Facebook.');
  return { p, c, app, pageToken: open(c.page_token_enc) };
}
/** @param {any} c @param {unknown} e @param {string} nothing */
async function refuse(c, e, nothing) {
  if (!isMeta(e)) throw e;
  const f = /** @type {meta.GraphFailure} */ (e);
  if (f.kind === 'token') { await needsReconnect(c, f.detail); throw new HttpError(409, 'RECONNECT', f.detail); }
  if (f.kind === 'unsure') throw new HttpError(502, 'META_UNSURE', `${f.detail} Look at the post on Facebook to see whether it changed.`);
  throw new HttpError(422, 'META_REFUSED', `${f.detail} ${nothing}`);
}
/** @param {string} product @param {string} tenant @param {string} ref @param {unknown} message */
export async function editPost(product, tenant, ref, message) {
  if (typeof message !== 'string' || !message.trim() || message.length > WORDS_MAX.facebook) throw new HttpError(400, 'VALIDATION', `message must be text of 1 to ${WORDS_MAX.facebook} characters.`);
  const { p, c, app, pageToken } = await changeable(product, tenant, ref);
  if (p.kind === 'story') throw new HttpError(409, 'CANT_CHANGE', 'A story has no words to change.');
  try { await meta.editFacebook(app, p.meta_post_id, pageToken, message, p.kind === 'video'); } catch (e) { await refuse(c, e, 'The post was not changed.'); }
  return postView(await known(product, tenant, ref));
}
/** @param {string} product @param {string} tenant @param {string} ref */
export async function deletePost(product, tenant, ref) {
  const p0 = await known(product, tenant, ref);
  if (p0.state === 'deleted') return postView(p0);
  const { p, c, app, pageToken } = await changeable(product, tenant, ref);
  try { await meta.deleteFacebook(app, p.meta_post_id, pageToken); } catch (e) { await refuse(c, e, 'The post was not deleted.'); }
  return postView(await move(p, p.state, { state: 'deleted' }));
}

/* ---------------- the background, and the console ---------------- */

/** Every minute: move waiting posts on, and stop calling a post that never finished sending "sending". */
export async function metaTick() {
  await q(`update core.meta_posts set state = 'unknown', updated_at = now(), detail = 'SimplexCore stopped while sending it. It may or may not have been posted. Look at the Page before sending it again as a new post.'
    where state = 'sending' and updated_at < now() - make_interval(mins => $1)`, [STUCK_MINUTES]);
  if (!metaOn() || !metaSealKey()) return;
  for (const p of await q('select * from core.meta_posts where next_check_at <= now() order by next_check_at limit 50')) {
    try { await advance(p); } catch (e) { console.error(`[meta] ${p.product_key} post:`, /** @type {Error} */ (e).message); }
  }
}
/** Hourly: forget what the privacy policy says we forget, and check each connection once a week. */
export async function pruneMeta() {
  const stale = await q('delete from core.meta_connects where expires_at < now() returning app_id, fb_user_id');
  if (metaOn()) for (const s of stale) if (s.fb_user_id) await letGo(s.app_id, s.fb_user_id);
  for (const t of await q(`select c.product_key, c.tenant_id from core.meta_connections c join core.tenants t using (product_key, tenant_id) where t.gone_at < now() - make_interval(days => $1)`, [TENANT_GONE_DAYS])) await disconnect(t.product_key, t.tenant_id);
  await q('delete from core.meta_posts where left_at < now() - make_interval(days => $1)', [KEEP_AFTER_LEAVING_DAYS]);
  if (!metaOn() || !metaSealKey()) return;
  for (const c of await q('select * from core.meta_connections where checked_at < now() - make_interval(days => $1) order by checked_at limit 50', [CHECK_EVERY_DAYS])) await check(c);
}
/** For the console: every connection, and the posts of the last 30 days that need a look. Never a token or a post's words. */
export async function metaOverview() {
  const name = 'coalesce(t.name, x.tenant_id) as tenant_name, p.name as product_name';
  const join = 'join core.products p on p.key = x.product_key left join core.tenants t on t.product_key = x.product_key and t.tenant_id = x.tenant_id';
  const [connections, posts, counts] = await Promise.all([
    q(`select x.product_key, x.tenant_id, x.app_id, ${name}, x.state, x.page_name, x.ig_username, x.problem, x.connected_at, x.checked_at from core.meta_connections x ${join} order by p.sort, tenant_name`),
    q(`select x.product_key, x.tenant_id, ${name}, x.ref, x.place, x.kind, x.state, x.detail, x.updated_at from core.meta_posts x ${join}
       where x.state in ('refused', 'not_sent', 'reconnect', 'unknown') and x.updated_at > now() - interval '30 days' order by x.updated_at desc limit 100`),
    q(`select product_key, tenant_id, count(*)::int as n from core.meta_posts where state = 'posted' and updated_at > now() - interval '30 days' group by 1, 2`),
  ]);
  return { posts, connections: connections.map(({ app_id: appId, ...c }) => { const moved = !appOf({ ...c, app_id: appId });
    return { ...c, state: moved ? 'reconnect' : c.state, problem: moved ? MOVED : c.problem, posted_30d: counts.find((n) => n.product_key === c.product_key && n.tenant_id === c.tenant_id)?.n || 0 }; }) };
}
