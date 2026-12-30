// @ts-check
// Connections and posts for Google Business Profile (D55): the rows, and the rules about them. lib/google-business.js
// does the talking to Google.
//
// - A connection counts only once the platform confirms who came back, as with Meta (lib/meta-store.js): nobody can be
//   tricked into connecting their profile to somebody else's account.
// - A post is claimed under the platform's own id before anything is sent, so a retry never posts twice. When Google gave
//   no clear answer, the state is 'unknown' and it is never sent again by itself.
// - Replies and hours can be written twice without harm, so they need no record here. Reviews are never stored.
import { createHash, randomBytes } from 'node:crypto';
import { corePool } from './db.js';
import { HttpError } from './errors.js';
import { gbpApp, gbpMissing, gbpOn, gbpSealKey } from './env.js';
import { openSecret, sealSecret } from './auth/totp.js';
import { returnAddress } from './return-address.js';
import * as google from './google-business.js';
import { SEND_AGAIN, fingerprint, hoursView, postOutcome, readWords, reviewView } from './logic/google-post.js';

export const CONNECT_MS = 10 * 60_000;
/** Google lets what it tells us be kept 30 days at most (its policies, "Content storage"); we stop short of that. */
export const KEEP_GOOGLE_DAYS = 28;
export const TENANT_GONE_DAYS = 30;
const CHECK_EVERY_DAYS = 7;
const STUCK_MINUTES = 5;
const PROCESSING_GIVE_UP_MS = 3 * 86_400_000;
export const REVIEWS_PAGE = 50;

const q = (/** @type {string} */ sql, /** @type {any[]} */ params = []) => corePool().query(sql, params).then((r) => r.rows);
const hash = (/** @type {string} */ s) => createHash('sha256').update(s).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const sealKey = () => { const k = gbpSealKey(); if (!k) throw notReady(); return k; };
const seal = (/** @type {string} */ s) => sealSecret(s, sealKey());
const open = (/** @type {string} */ s) => openSecret(s, sealKey());
/** @param {unknown} e @returns {google.GoogleFailure} the failure, or rethrows anything else */
const failure = (e) => { if (e instanceof google.GoogleFailure) return e; throw e; };
const notReady = () => new HttpError(503, 'GOOGLE_NOT_CONFIGURED', `Google isn't ready to connect yet: ${gbpMissing().join(', ')} is not set.`);

/** @param {{ client_id: string, refresh_enc: string }} c @returns {google.Who | null} null: made with an OAuth client we no longer use */
const whoOf = (c) => { const app = gbpApp(); return app && app.id === c.client_id && c.refresh_enc ? { app, refresh: open(c.refresh_enc) } : null; };
const isMoved = (/** @type {any} */ c) => { const app = gbpApp(); return !app || app.id !== c.client_id; };
const MOVED = 'The Google connection was renewed on our side. Connect Google again.';

/* ---------------- connecting ---------------- */

/** Start connecting: the address to send the person's browser to. Works once, for ten minutes. @param {string} product @param {string} tenant @param {unknown} returnUrl */
export async function startConnect(product, tenant, returnUrl) {
  const app = gbpApp();
  if (!app || gbpMissing().length) throw notReady();
  const back = await returnAddress(product, tenant, returnUrl);
  if (!back) throw new HttpError(400, 'RETURN_URL', 'return_url must be an https address at one of this tenant\'s own live domains, or its address on the platform, as SimplexCore last read them.');
  const state = token(), expires = new Date(Date.now() + CONNECT_MS);
  await q('insert into core.google_connects (product_key, tenant_id, state_hash, return_url, expires_at, client_id) values ($1, $2, $3, $4, $5, $6)', [product, tenant, hash(state), back, expires, app.id]);
  return { url: google.authorizeUrl(app, state), expires_at: expires.toISOString() };
}

/**
 * The browser is back from Google. Answers where to send it next, or null when the state isn't one of ours, was used, or
 * ran out. Only fixed words travel in the address: never a token, Google's code or Google's own message.
 * @param {{ state: unknown, code: unknown, error: unknown }} r @returns {Promise<string | null>}
 */
export async function finishConnect({ state, code, error }) {
  if (typeof state !== 'string' || !state) return null;
  const c = (await q('update core.google_connects set used_at = now() where state_hash = $1 and used_at is null and expires_at > now() returning *', [hash(state)]))[0];
  if (!c) return null;
  const back = (/** @type {Record<string, string>} */ p) => { const u = new URL(c.return_url); for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v); return u.toString(); };
  if (error) return back({ google: 'cancelled' });
  const app = gbpApp();
  if (!app || app.id !== c.client_id || typeof code !== 'string' || !code || code.length > 4000) return back({ google: 'failed' });
  try {
    const x = await google.exchangeCode(app, code);
    const confirm = token();
    await q('update core.google_connects set confirm_hash = $2, google_id = $3, refresh_enc = $4, expires_at = $5 where id = $1', [c.id, hash(confirm), x.googleId, seal(x.refresh), new Date(Date.now() + CONNECT_MS)]);
    return back({ google: 'confirm', google_code: confirm });
  } catch (e) {
    const f = failure(e);
    console.error(`[google] connect failed for ${c.product_key}: ${f.message}`);
    return back({ google: f.kind === 'denied' ? 'not_allowed' : 'failed' });
  }
}

/**
 * The platform confirms that the person who came back is signed in to this tenant. A profile chosen before is kept when
 * this person can still manage it. @param {string} product @param {string} tenant @param {unknown} code
 */
export async function confirmConnect(product, tenant, code) {
  const expired = () => new HttpError(409, 'CONNECT_EXPIRED', 'This connection was already used or has run out. Press Connect Google again.');
  const c = typeof code === 'string' && code ? (await q('select * from core.google_connects where confirm_hash = $1 and product_key = $2 and tenant_id = $3 and expires_at > now()', [hash(code), product, tenant]))[0] : null;
  if (!c) throw expired();
  const who = whoOf(c);
  if (!who) throw new HttpError(409, 'RECONNECT', MOVED);
  const before = (await q('select google_id, client_id, refresh_enc, location_id from core.google_connections where product_key = $1 and tenant_id = $2', [product, tenant]))[0];
  const place = before && before.location_id ? (await placesOf(who)).find((l) => l.location === before.location_id) : null;
  const client = await corePool().connect();
  try {
    await client.query('begin');
    if (!(await client.query('delete from core.google_connects where id = $1 returning 1', [c.id])).rows.length) throw expired();
    await client.query('delete from core.google_connections where product_key = $1 and tenant_id = $2', [product, tenant]);
    await client.query(`insert into core.google_connections (product_key, tenant_id, client_id, google_id, refresh_enc, state, account_id, location_id, title, address, verified, seen_at)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())`, [product, tenant, c.client_id, c.google_id, c.refresh_enc, place ? 'connected' : 'choose_location', ...placeColumns(place)]);
    await client.query('update core.google_posts set left_at = null where product_key = $1 and tenant_id = $2', [product, tenant]);
    await client.query('commit');
  } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  if (before) await letGo(before);
  return connection(product, tenant);
}
/** @param {Awaited<ReturnType<typeof google.locations>>[number] | null | undefined} l */
const placeColumns = (l) => (l ? [l.account, l.location, l.title, l.address, l.verified] : [null, null, null, null, null]);

/** @param {google.Who} who */
async function placesOf(who) {
  try { return await google.locations(who); } catch (e) {
    const f = failure(e);
    if (f.kind === 'token') throw new HttpError(409, 'RECONNECT', f.detail);
    throw new HttpError(502, 'GOOGLE_UNREACHABLE', `The profiles couldn't be read. ${f.detail}`);
  }
}

/** @param {string} product @param {string} tenant */
const rowFor = async (product, tenant) => (await q('select * from core.google_connections where product_key = $1 and tenant_id = $2', [product, tenant]))[0] || null;
/** The connection and whose permission it holds, or a 409 saying what is missing. @param {string} product @param {string} tenant */
async function connected(product, tenant) {
  const c = await rowFor(product, tenant);
  if (!c) throw new HttpError(409, 'NOT_CONNECTED', 'Google isn\'t connected.');
  const who = whoOf(c);
  if (!who) throw new HttpError(409, 'RECONNECT', MOVED);
  return { c, who };
}
/** The same, ready to act on the chosen profile. @param {string} product @param {string} tenant */
async function usable(product, tenant) {
  const { c, who } = await connected(product, tenant);
  if (c.state === 'reconnect') throw new HttpError(409, 'RECONNECT', 'Google needs to be connected again. Nothing was sent.');
  if (c.state !== 'connected') throw new HttpError(409, 'CHOOSE_LOCATION', 'Choose which Google profile to use first. Nothing was sent.');
  return { c, who, place: { account: c.account_id, location: c.location_id } };
}
/** What a platform may know of a connection: never a token, nor who connected it. @param {string} product @param {string} tenant */
export async function connection(product, tenant) {
  const c = await rowFor(product, tenant);
  if (!c) return { state: 'none', location: null, problem: null, connected_at: null };
  const moved = isMoved(c);
  return { state: moved ? 'reconnect' : c.state, location: c.location_id ? { id: c.location_id, title: c.title, address: c.address, verified: c.verified } : null, problem: moved ? MOVED : c.problem, connected_at: c.connected_at };
}
/** @param {string} product @param {string} tenant */
export async function listLocations(product, tenant) {
  const { c, who } = await connected(product, tenant);
  return (await placesOf(who)).map((l) => ({ id: l.location, title: l.title, address: l.address, verified: l.verified, chosen: l.location === c.location_id }));
}
/** @param {string} product @param {string} tenant @param {unknown} locationId */
export async function chooseLocation(product, tenant, locationId) {
  const { who } = await connected(product, tenant);
  const l = (await placesOf(who)).find((x) => x.location === locationId);
  if (!l) throw new HttpError(400, 'NO_SUCH_LOCATION', 'location_id must be one of the profiles this connection can manage.');
  await q(`update core.google_connections set state = 'connected', problem = null, checked_at = now(), seen_at = now(), account_id = $3, location_id = $4, title = $5, address = $6, verified = $7
    where product_key = $1 and tenant_id = $2`, [product, tenant, ...placeColumns(l)]);
  return connection(product, tenant);
}

/** Only the connection that was tried: one made again meanwhile is left alone. @param {any} c @param {string} problem */
const needsReconnect = (c, problem) => q(`update core.google_connections set state = 'reconnect', problem = $4 where product_key = $1 and tenant_id = $2 and refresh_enc = $3`, [c.product_key, c.tenant_id, c.refresh_enc, problem]);
/** Read the profile again. Only a clear "no longer" changes the connection's state. @param {any} c */
async function check(c) {
  await q('update core.google_connections set checked_at = now() where product_key = $1 and tenant_id = $2', [c.product_key, c.tenant_id]);
  const who = whoOf(c);
  if (!who || c.state !== 'connected') return;
  try {
    const l = await google.readLocation(who, c.location_id);
    await q('update core.google_connections set title = $4, address = $5, verified = $6, seen_at = now() where product_key = $1 and tenant_id = $2 and refresh_enc = $3', [c.product_key, c.tenant_id, c.refresh_enc, l.title, l.address, l.verified]);
  } catch (e) {
    const f = failure(e);
    if (['token', 'denied', 'gone'].includes(f.kind)) await needsReconnect(c, f.detail);
  }
}
/** @param {string} product @param {string} tenant */
export async function checkConnection(product, tenant) { await check((await connected(product, tenant)).c); return connection(product, tenant); }

/**
 * Google's permission is one per person for our whole project, so it is taken back only when no other tenant relies on
 * the same person. Best effort: our own copy is already gone. @param {any} c @returns {Promise<boolean>}
 */
async function letGo(c) {
  if (!c.refresh_enc || !c.google_id || !gbpSealKey()) return false;
  if ((await q(`select 1 from core.google_connections where google_id = $1 and client_id = $2 union all
    select 1 from core.google_connects where google_id = $1 and client_id = $2 and expires_at > now()`, [c.google_id, c.client_id])).length) return false;
  try { await google.revoke(open(c.refresh_enc)); return true; } catch (e) { failure(e); return false; }
}
/** Disconnect: our copy of the permission is deleted at once. @param {string} product @param {string} tenant */
export async function disconnect(product, tenant) {
  const c = (await q(`with gone as (delete from core.google_connections where product_key = $1 and tenant_id = $2 returning *),
      left_posts as (update core.google_posts set left_at = now(), next_check_at = null where product_key = $1 and tenant_id = $2 and exists (select 1 from gone))
    select * from gone`, [product, tenant]))[0];
  return { disconnected: !!c, title: c ? c.title : null, removed_on_google: c ? await letGo(c) : false };
}

/* ---------------- reviews and hours: read and written on Google, never kept here ---------------- */

/** A failed read or a write that is safe to repeat. @param {any} c @param {unknown} e @param {string} nothing @returns {Promise<never>} */
async function refuse(c, e, nothing) {
  const f = failure(e);
  if (f.kind === 'token') { await needsReconnect(c, f.detail); throw new HttpError(409, 'RECONNECT', `${f.detail} ${nothing}`); }
  if (f.kind === 'unsure') throw new HttpError(502, 'GOOGLE_UNSURE', `${f.detail} It is safe to try again.`);
  if (f.kind === 'setup') throw new HttpError(503, 'GOOGLE_NOT_CONFIGURED', `${f.detail} ${nothing}`);
  if (f.kind === 'gone') throw new HttpError(404, 'GOOGLE_GONE', `${f.detail} ${nothing}`);
  throw new HttpError(422, 'GOOGLE_REFUSED', `${f.detail} ${nothing}`);
}
/** @param {string} product @param {string} tenant @param {string} pageToken */
export async function listReviews(product, tenant, pageToken) {
  const { c, who, place } = await usable(product, tenant);
  let r; try { r = await google.reviews(who, place, { size: REVIEWS_PAGE, pageToken }); } catch (e) { return refuse(c, e, 'No reviews were read.'); }
  const reviews = (Array.isArray(r.reviews) ? r.reviews : []).map(reviewView);
  // An unverified profile answers "none" too. That is not the same as having no reviews, so look before saying so.
  if (!reviews.length && !pageToken) {
    let l; try { l = await google.readLocation(who, c.location_id); } catch (e) { return refuse(c, e, 'No reviews were read.'); }
    if (!l.verified) throw new HttpError(409, 'NOT_VERIFIED', 'Google hasn\'t verified this profile, so it won\'t show its reviews here. Verify it on Google first.');
  }
  return { reviews, total: Number.isInteger(r.totalReviewCount) ? r.totalReviewCount : reviews.length, average: typeof r.averageRating === 'number' && r.averageRating > 0 ? r.averageRating : null, next_page_token: r.nextPageToken || null };
}
/** One review as Google has it now, for a last look before replying. @param {string} product @param {string} tenant @param {string} review */
export async function getReview(product, tenant, review) {
  const { c, who, place } = await usable(product, tenant);
  try { return reviewView(await google.review(who, place, review)); } catch (e) { return refuse(c, e, 'The review couldn\'t be read.'); }
}
/** @param {string} product @param {string} tenant @param {string} review @param {string} comment */
export async function replyTo(product, tenant, review, comment) {
  const { c, who, place } = await usable(product, tenant);
  try { return reviewView({ reviewReply: await google.reply(who, place, review, comment) }).reply; } catch (e) { return refuse(c, e, 'The reply was not posted.'); }
}
/** @param {string} product @param {string} tenant @param {string} review */
export async function removeReply(product, tenant, review) {
  const { c, who, place } = await usable(product, tenant);
  try { await google.deleteReply(who, place, review); } catch (e) { await refuse(c, e, 'The reply was not removed.'); }
}
/** @param {string} product @param {string} tenant */
export async function getHours(product, tenant) {
  const { c, who } = await usable(product, tenant);
  try { return hoursView(await google.readHours(who, c.location_id)); } catch (e) { return refuse(c, e, 'The hours couldn\'t be read.'); }
}
/** @param {string} product @param {string} tenant @param {{ mask: string[], body: any }} h */
export async function setHours(product, tenant, h) {
  const { c, who } = await usable(product, tenant);
  try { return hoursView({ ...await google.readHours(who, c.location_id), ...await google.writeHours(who, c.location_id, h.mask, h.body) }); } catch (e) { return refuse(c, e, 'The hours were not changed.'); }
}

/* ---------------- posts and photos ---------------- */

/** @param {any} p */
const postView = (p) => ({ ref: p.ref, kind: p.kind, state: p.state, detail: p.detail, permalink: p.permalink, can_send_again: SEND_AGAIN.includes(p.state), updated_at: p.updated_at });
/** @param {string} product @param {string} tenant @param {string} ref */
const postRow = async (product, tenant, ref) => (await q('select * from core.google_posts where product_key = $1 and tenant_id = $2 and ref = $3', [product, tenant, ref]))[0] || null;
/** Move a post on, only from the state it is expected to be in. @param {any} p @param {string} from @param {{ state: string, detail?: string | null, google_post_id?: string, permalink?: string | null }} to */
async function move(p, from, to) {
  const row = (await q(`update core.google_posts set state = $5, detail = $6, google_post_id = coalesce($7, google_post_id), permalink = coalesce($8, permalink), next_check_at = $9, updated_at = now()
    where product_key = $1 and tenant_id = $2 and ref = $3 and state = $4 returning *`,
  [p.product_key, p.tenant_id, p.ref, from, to.state, to.detail || null, to.google_post_id || null, to.permalink || null, to.state === 'processing' ? new Date(Date.now() + 60_000) : null]))[0];
  return row || postRow(p.product_key, p.tenant_id, p.ref);
}

/** Send one approved post or photo. @param {string} product @param {string} tenant @param {import('./logic/google-post.js').Post} post */
export async function publish(product, tenant, post) {
  const print = fingerprint(post);
  const had = await postRow(product, tenant, post.ref);
  if (had && !SEND_AGAIN.includes(had.state)) return again(had, print);
  const { c, who, place } = await usable(product, tenant);
  const p = (await q(`insert into core.google_posts as g (product_key, tenant_id, ref, fingerprint, kind, state, location_id) values ($1, $2, $3, $4, $5, 'sending', $6)
    on conflict (product_key, tenant_id, ref) do update set fingerprint = excluded.fingerprint, kind = excluded.kind, state = 'sending', detail = null, location_id = excluded.location_id,
      google_post_id = null, permalink = null, next_check_at = null, updated_at = now() where g.state = any($7::text[]) returning *`, [product, tenant, post.ref, print, post.kind, c.location_id, SEND_AGAIN]))[0];
  if (!p) return again(await postRow(product, tenant, post.ref), print); // another request claimed it first
  let asked = false, r;
  try { await google.ready(who); asked = true; r = await google.createPost(who, place, post); } catch (e) {
    const f = failure(e);
    if (f.kind === 'token') await needsReconnect(c, f.detail);
    return seen(await move(p, 'sending', f.kind === 'token' ? { state: 'reconnect', detail: f.detail } : f.kind !== 'unsure' ? { state: 'refused', detail: f.detail }
      : asked ? { state: 'unknown', detail: `${f.detail} It may or may not have been posted. Look at the profile before sending it again as a new post.` }
        : { state: 'not_sent', detail: `${f.detail} Nothing was posted. It is safe to send again.` }));
  }
  try { return seen(await move(p, 'sending', { ...postOutcome(r.raw), google_post_id: r.postId, permalink: r.permalink })); } catch (e) {
    console.error('[google] posted, but the outcome could not be recorded:', /** @type {Error} */ (e).message);
    throw new HttpError(503, 'POSTED_NOT_RECORDED', 'It was sent to Google, but SimplexCore couldn\'t record that. Look at the profile before sending it again.');
  }
}
const seen = (/** @type {any} */ p) => ({ repeat: false, post: postView(p) });
/** @param {any} p @param {string} print */
function again(p, print) {
  if (p.fingerprint !== print) throw new HttpError(409, 'REF_USED', 'This ref was already used for a different post. Nothing was sent.');
  return { repeat: true, post: postView(p) };
}

/** Ask Google about a post it was still checking. @param {any} p */
async function advance(p) {
  if (p.state !== 'processing') return p;
  const c = await rowFor(p.product_key, p.tenant_id), who = c && c.state === 'connected' && c.location_id === p.location_id ? whoOf(c) : null;
  const age = Date.now() - new Date(p.updated_at).getTime();
  if (who) {
    try {
      const r = await google.readPost(who, { account: c.account_id, location: c.location_id }, p.google_post_id), to = postOutcome(r);
      if (to.state !== 'processing') return move(p, 'processing', { ...to, permalink: r.searchUrl || null });
    } catch (e) {
      const f = failure(e);
      if (f.kind === 'token') await needsReconnect(c, f.detail);
      if (f.kind === 'gone') return move(p, 'processing', { state: 'rejected', detail: 'Google took the post, and it is no longer there.' });
    }
  }
  if (age > PROCESSING_GIVE_UP_MS) return move(p, 'processing', { state: 'unknown', detail: 'Google never said whether it went live. Look at the profile.' });
  await q(`update core.google_posts set next_check_at = $4 where product_key = $1 and tenant_id = $2 and ref = $3 and state = 'processing'`, [p.product_key, p.tenant_id, p.ref, new Date(Date.now() + (age < 3_600_000 ? 5 : 60) * 60_000)]);
  return p;
}
/** @param {string} product @param {string} tenant @param {string} ref */
async function known(product, tenant, ref) {
  const p = await postRow(product, tenant, ref);
  if (!p) throw new HttpError(404, 'NO_SUCH_POST', 'There is no post with that ref.');
  return p;
}
/** @param {string} product @param {string} tenant @param {string} ref */
export async function readPostState(product, tenant, ref) { return postView(await advance(await known(product, tenant, ref))); }
/** @param {string} product @param {string} tenant @param {any} p */
async function changeable(product, tenant, p) {
  if (!['posted', 'processing', 'rejected'].includes(p.state)) throw new HttpError(409, 'CANT_CHANGE', 'Only a post that is on Google can be changed or deleted.');
  const u = await usable(product, tenant);
  if (u.c.location_id !== p.location_id) throw new HttpError(409, 'CANT_CHANGE', 'This post is on a profile that isn\'t the one chosen now. Change it on Google.');
  return u;
}
/** @param {string} product @param {string} tenant @param {string} ref @param {unknown} message */
export async function editPost(product, tenant, ref, message) {
  const words = readWords(message);
  if (!words.ok) throw new HttpError(400, 'VALIDATION', words.message);
  const p = await known(product, tenant, ref);
  if (p.kind === 'photo') throw new HttpError(409, 'CANT_CHANGE', 'A photo has no words to change.');
  const { c, who, place } = await changeable(product, tenant, p);
  let r; try { r = await google.editPost(who, place, p.google_post_id, words.message); } catch (e) { return refuse(c, e, 'The post was not changed.'); }
  return postView(await move(p, p.state, { ...postOutcome(r), permalink: r.searchUrl || null }));
}
/** @param {string} product @param {string} tenant @param {string} ref */
export async function deletePost(product, tenant, ref) {
  const p = await known(product, tenant, ref);
  if (p.state === 'deleted') return postView(p);
  const { c, who, place } = await changeable(product, tenant, p);
  try { await google.deletePost(who, place, p.kind, p.google_post_id); } catch (e) { return refuse(c, e, 'The post was not deleted.'); }
  return postView(await move(p, p.state, { state: 'deleted' }));
}

/* ---------------- the background, and the console ---------------- */

/** Every minute: ask about posts Google was still checking, and stop calling a post that never finished sending "sending". */
export async function googleTick() {
  await q(`update core.google_posts set state = 'unknown', updated_at = now(), detail = 'SimplexCore stopped while sending it. It may or may not have been posted. Look at the profile before sending it again as a new post.'
    where state = 'sending' and updated_at < now() - make_interval(mins => $1)`, [STUCK_MINUTES]);
  if (!gbpOn() || gbpMissing().length) return;
  for (const p of await q('select * from core.google_posts where next_check_at <= now() order by next_check_at limit 50')) {
    try { await advance(p); } catch (e) { console.error(`[google] ${p.product_key} post:`, /** @type {Error} */ (e).message); }
  }
}
/** Hourly: forget what has to be forgotten, and read each connected profile again once a week. */
export async function pruneGoogle() {
  const stale = await q('delete from core.google_connects where expires_at < now() returning google_id, client_id, refresh_enc');
  for (const s of stale) await letGo(s);
  for (const t of await q(`select c.product_key, c.tenant_id from core.google_connections c join core.tenants t using (product_key, tenant_id) where t.gone_at < now() - make_interval(days => $1)`, [TENANT_GONE_DAYS])) await disconnect(t.product_key, t.tenant_id);
  await q('delete from core.google_posts where left_at < now() - make_interval(days => $1)', [KEEP_GOOGLE_DAYS]);
  if (gbpOn() && !gbpMissing().length) for (const c of await q('select * from core.google_connections where checked_at < now() - make_interval(days => $1) order by checked_at limit 50', [CHECK_EVERY_DAYS])) await check(c);
  // Google's own words about a profile or a post are kept 30 days at most. A profile still read each week stays fresh.
  await q('update core.google_connections set title = null, address = null, verified = null where title is not null and seen_at < now() - make_interval(days => $1)', [KEEP_GOOGLE_DAYS]);
  await q('update core.google_posts set permalink = null, detail = null where (permalink is not null or detail is not null) and updated_at < now() - make_interval(days => $1)', [KEEP_GOOGLE_DAYS]);
}
/** For the console: every connection, and the posts of the last 28 days that need a look. Never a token, a review or a post's words. */
export async function googleOverview() {
  const name = 'coalesce(t.name, x.tenant_id) as tenant_name, p.name as product_name';
  const join = 'join core.products p on p.key = x.product_key left join core.tenants t on t.product_key = x.product_key and t.tenant_id = x.tenant_id';
  const [connections, posts] = await Promise.all([
    q(`select x.product_key, x.tenant_id, x.client_id, ${name}, x.state, x.title, x.address, x.verified, x.problem, x.connected_at, x.checked_at,
        (select count(*)::int from core.google_posts g where g.product_key = x.product_key and g.tenant_id = x.tenant_id and g.state = 'posted' and g.updated_at > now() - interval '30 days') as posted_30d
      from core.google_connections x ${join} order by p.sort, tenant_name`),
    q(`select x.product_key, x.tenant_id, ${name}, x.ref, x.kind, x.state, x.detail, x.updated_at from core.google_posts x ${join}
       where x.state in ('refused', 'rejected', 'not_sent', 'reconnect', 'unknown') and x.updated_at > now() - interval '28 days' order by x.updated_at desc limit 100`),
  ]);
  return { posts, connections: connections.map(({ client_id: clientId, ...c }) => { const moved = isMoved({ client_id: clientId }); return { ...c, state: moved ? 'reconnect' : c.state, problem: moved ? MOVED : c.problem }; }) };
}
