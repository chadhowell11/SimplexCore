// @ts-check
// Google Business Profile, for every platform (D55, docs/GOOGLE-DESIGN.md): THE ONLY file that calls it, or Google's
// sign-in. Every call goes to Google's own fixed hosts, never an address anyone typed; a picture's address is handed to
// Google, which fetches it.
//
// A failure is thrown as a GoogleFailure whose `kind` says what is known (logic/google-post.js googleProblem). Tokens
// never appear in a message or a log line. Reviews pass through and are never kept.
import { createHash } from 'node:crypto';
import { gbpOn, publicOrigin, testBase } from './env.js';
import { googleProblem } from './logic/google-post.js';

export const SCOPE = 'https://www.googleapis.com/auth/business.manage';
const HOSTS = Object.freeze({
  auth: 'https://accounts.google.com', oauth: 'https://oauth2.googleapis.com',
  accounts: 'https://mybusinessaccountmanagement.googleapis.com/v1', info: 'https://mybusinessbusinessinformation.googleapis.com/v1', v4: 'https://mybusiness.googleapis.com/v4',
});
const TIMEOUT_MS = 20_000;
const LOCATION_FIELDS = 'name,title,storefrontAddress,metadata';
/** One person's profiles: enough for a chain, and never an endless read. */
const MAX_PAGES = 10;

export class GoogleFailure extends Error {
  /** @param {ReturnType<typeof googleProblem>['kind']} kind @param {string} detail */
  constructor(kind, detail) { super(detail); this.kind = kind; this.detail = detail; }
}
/** @typedef {import('./env.js').GbpApp} App */
/** @typedef {{ app: App, refresh: string }} Who whose permission a call uses */
/** @typedef {{ account: string, location: string }} Place a profile: the ids of the account that holds it and of itself */

const at = (/** @type {keyof typeof HOSTS} */ host) => { const t = testBase('testGbpBase'); return t ? `${t}/${host}` : HOSTS[host]; };
const id = (/** @type {string} */ v) => encodeURIComponent(v);
const placePath = (/** @type {Place} */ p) => `/accounts/${id(p.account)}/locations/${id(p.location)}`;

/** Google's way back to us, as it must be typed into the OAuth client. */
export const redirectAddress = () => `${(publicOrigin() || '').replace(/\/+$/, '')}/gbp/callback`;

/** Google's consent screen for one connect. `openid` only tells us which account it was. @param {App} app @param {string} state */
export function authorizeUrl(app, state) {
  const u = new URL(`${at('auth')}/o/oauth2/v2/auth`);
  for (const [k, v] of Object.entries({ client_id: app.id, redirect_uri: redirectAddress(), response_type: 'code', scope: `openid ${SCOPE}`, access_type: 'offline', prompt: 'consent select_account', state })) u.searchParams.set(k, v);
  return u.toString();
}

/** @param {string} url @param {RequestInit} init */
async function send(url, init) {
  if (!gbpOn()) throw new GoogleFailure('refused', 'SimplexIT\'s Google connection is switched off just now.');
  let res;
  try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'manual' }); } catch (e) {
    throw new GoogleFailure('unsure', /** @type {any} */ (e).name === 'TimeoutError' ? 'Google took too long to answer.' : 'Google couldn\'t be reached.');
  }
  let body = null, text = '';
  try { text = await res.text(); body = text ? JSON.parse(text) : {}; } catch { if (res.ok) throw new GoogleFailure('unsure', 'Google\'s answer couldn\'t be read.'); }
  return { ok: res.ok, status: res.status, body };
}
/** @param {string} path @param {Record<string, string>} params */
const form = (path, params) => send(`${at('oauth')}${path}`, { method: 'POST', body: new URLSearchParams(params) });

/** The code from Google's screen, turned into lasting permission and whose it is. @param {App} app @param {string} code */
export async function exchangeCode(app, code) {
  const r = await form('/token', { grant_type: 'authorization_code', code, client_id: app.id, client_secret: app.secret, redirect_uri: redirectAddress() });
  if (!r.ok || !r.body) throw new GoogleFailure(r.status >= 500 ? 'unsure' : 'refused', `Google refused the sign-in (${String((r.body && r.body.error) || r.status).slice(0, 60)}).`);
  // The person can untick the permission on Google's screen and still press Continue.
  if (!String(r.body.scope || '').split(' ').includes(SCOPE)) throw new GoogleFailure('denied', 'The permission to manage the profile wasn\'t given.');
  let sub = ''; // straight from Google over TLS with our secret, so its signature needs no second check
  try { sub = String(JSON.parse(Buffer.from(String(r.body.id_token).split('.')[1], 'base64url').toString('utf8')).sub || ''); } catch { sub = ''; }
  if (!r.body.refresh_token || !sub) throw new GoogleFailure('unsure', 'Google didn\'t say who connected.');
  return { refresh: String(r.body.refresh_token), googleId: sub };
}

/** Access tokens last an hour; kept in memory only, under a hash of what they came from. @type {Map<string, { token: string, until: number }>} */
const cache = new Map();
const cacheKey = (/** @type {Who} */ w) => createHash('sha256').update(`${w.app.id} ${w.refresh}`).digest('hex');
/** @param {Who} who */
async function accessToken(who) {
  const key = cacheKey(who), had = cache.get(key);
  if (had && had.until > Date.now()) return had.token;
  const r = await form('/token', { grant_type: 'refresh_token', refresh_token: who.refresh, client_id: who.app.id, client_secret: who.app.secret });
  if (!r.ok || !r.body || !r.body.access_token) {
    if (r.body && r.body.error === 'invalid_grant') throw new GoogleFailure('token', 'Google no longer accepts this connection. Connect Google again.');
    if (r.status >= 500 || r.ok) throw new GoogleFailure('unsure', 'Google had a problem of its own and gave no clear answer.');
    throw new GoogleFailure('setup', 'Google refused SimplexIT\'s own sign-in details. This is ours to fix; connecting again won\'t help.');
  }
  if (cache.size > 500) cache.clear();
  cache.set(key, { token: String(r.body.access_token), until: Date.now() + Math.max(0, (Number(r.body.expires_in) || 0) - 120) * 1000 });
  return String(r.body.access_token);
}
/** Get a token before anything that can't be repeated, so a failure there is known to have changed nothing. @param {Who} who */
export async function ready(who) { await accessToken(who); }

/**
 * One call. A 401 means Google did nothing, so it is tried once more with a fresh token.
 * @param {Who} who @param {'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'} method @param {'accounts' | 'info' | 'v4'} host @param {string} path
 * @param {{ query?: Record<string, string>, body?: any }} [o]
 */
async function call(who, method, host, path, { query = {}, body } = {}) {
  const u = new URL(`${at(host)}${path}`);
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  for (let again = false; ; again = true) {
    const r = await send(u.toString(), { method, headers: { authorization: `Bearer ${await accessToken(who)}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (r.ok) return r.body || {};
    if (r.status === 401) { cache.delete(cacheKey(who)); if (!again) continue; }
    const p = googleProblem(r.body && r.body.error, r.status);
    throw new GoogleFailure(p.kind, p.detail);
  }
}
/** Every page of a list. @param {Who} who @param {'accounts' | 'info'} host @param {string} path @param {string} field @param {Record<string, string>} query */
async function all(who, host, path, field, query) {
  const out = []; let pageToken = '';
  for (let i = 0; i < MAX_PAGES; i++) {
    const r = await call(who, 'GET', host, path, { query: { ...query, ...(pageToken ? { pageToken } : {}) } });
    out.push(...(Array.isArray(r[field]) ? r[field] : []));
    pageToken = r.nextPageToken ? String(r.nextPageToken) : '';
    if (!pageToken) break;
  }
  return out;
}

/** @param {any} l */
function locationView(l) {
  const a = l.storefrontAddress || {}, m = l.metadata || {};
  return { location: String(l.name || '').replace(/^.*locations\//, ''), title: String(l.title || 'Unnamed profile').slice(0, 200),
    address: [...(Array.isArray(a.addressLines) ? a.addressLines : []), a.locality, a.administrativeArea].filter(Boolean).join(', ').slice(0, 300) || null, verified: m.hasVoiceOfMerchant === true };
}
/** The profiles this person can manage, each once, with the account that holds it. @param {Who} who */
export async function locations(who) {
  const found = new Map();
  for (const a of await all(who, 'accounts', '/accounts', 'accounts', { pageSize: '20' })) {
    const account = String(a.name || '').replace(/^accounts\//, '');
    if (!account) continue;
    for (const l of await all(who, 'info', `/accounts/${id(account)}/locations`, 'locations', { readMask: LOCATION_FIELDS, pageSize: '100' })) {
      const v = locationView(l);
      if (v.location && !found.has(v.location)) found.set(v.location, { account, ...v });
    }
  }
  return [...found.values()];
}
/** The profile as Google has it now. @param {Who} who @param {string} location */
export async function readLocation(who, location) { return locationView(await call(who, 'GET', 'info', `/locations/${id(location)}`, { query: { readMask: LOCATION_FIELDS } })); }

/** Take back every permission this person gave our project, whichever tenant it was for. Already gone counts as done. @param {string} refresh */
export async function revoke(refresh) {
  const r = await form('/revoke', { token: refresh });
  if (!r.ok && !(r.status === 400 && r.body && r.body.error === 'invalid_token')) throw new GoogleFailure('unsure', 'Google didn\'t confirm that the permission was taken back.');
}

/* ---------------- reviews ---------------- */

/** One page of reviews, newest first. @param {Who} who @param {Place} p @param {{ size: number, pageToken: string }} o */
export async function reviews(who, p, { size, pageToken }) {
  return call(who, 'GET', 'v4', `${placePath(p)}/reviews`, { query: { pageSize: String(size), orderBy: 'updateTime desc', ...(pageToken ? { pageToken } : {}) } });
}
/** One review as Google has it now. @param {Who} who @param {Place} p @param {string} review */
export async function review(who, p, review) { return call(who, 'GET', 'v4', `${placePath(p)}/reviews/${id(review)}`); }
/** Write or replace the business's reply. @param {Who} who @param {Place} p @param {string} review @param {string} comment */
export async function reply(who, p, review, comment) { return call(who, 'PUT', 'v4', `${placePath(p)}/reviews/${id(review)}/reply`, { body: { comment } }); }
/** @param {Who} who @param {Place} p @param {string} review */
export async function deleteReply(who, p, review) { await call(who, 'DELETE', 'v4', `${placePath(p)}/reviews/${id(review)}/reply`); }

/* ---------------- posts and photos ---------------- */

const shelf = (/** @type {string} */ kind) => (kind === 'photo' ? 'media' : 'localPosts');
/** @param {Who} who @param {Place} p @param {import('./logic/google-post.js').Post} post @returns {Promise<{ postId: string, permalink: string | null, raw: any }>} */
export async function createPost(who, p, post) {
  const r = await call(who, 'POST', 'v4', `${placePath(p)}/${shelf(post.kind)}`, { body: post.body });
  const postId = String(r.name || '').split('/').pop();
  if (!postId) throw new GoogleFailure('unsure', 'Google didn\'t say whether it was posted.');
  return { postId, permalink: r.searchUrl || r.googleUrl || null, raw: r };
}
/** @param {Who} who @param {Place} p @param {string} postId */
export async function readPost(who, p, postId) { return call(who, 'GET', 'v4', `${placePath(p)}/localPosts/${id(postId)}`); }
/** @param {Who} who @param {Place} p @param {string} postId @param {string} summary */
export async function editPost(who, p, postId, summary) { return call(who, 'PATCH', 'v4', `${placePath(p)}/localPosts/${id(postId)}`, { query: { updateMask: 'summary' }, body: { summary } }); }
/** Already gone counts as done. @param {Who} who @param {Place} p @param {string} kind @param {string} postId */
export async function deletePost(who, p, kind, postId) {
  try { await call(who, 'DELETE', 'v4', `${placePath(p)}/${shelf(kind)}/${id(postId)}`); } catch (e) { if (!(e instanceof GoogleFailure) || e.kind !== 'gone') throw e; }
}

/* ---------------- hours ---------------- */

/** @param {Who} who @param {string} location */
export async function readHours(who, location) { return call(who, 'GET', 'info', `/locations/${id(location)}`, { query: { readMask: 'regularHours,specialHours' } }); }
/** @param {Who} who @param {string} location @param {string[]} mask @param {any} body */
export async function writeHours(who, location, mask, body) { return call(who, 'PATCH', 'info', `/locations/${id(location)}`, { query: { updateMask: mask.join(',') }, body }); }
