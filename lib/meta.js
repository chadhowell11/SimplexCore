// @ts-check
// Meta, for every platform (D31, docs/META-DESIGN.md §4): THE ONLY file that calls Meta. Ported from Restful's lib/meta.js
// (its D336), with Instagram, stories, scheduling, editing and deleting added. Every call goes to Meta's own fixed
// hosts, never an address anyone typed; a picture's address is handed to Meta, which fetches it.
//
// A failure is thrown as a GraphFailure whose `kind` says what is known: 'token' (reconnect), 'refused' (a clear no),
// 'gone', or 'unsure' (no clear answer: it may have happened). Tokens never appear in a message or a log line.
//
// Every function takes the Meta app it acts as (lib/env.js metaApp): platforms can share one or have their own.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { metaGraphVersion, metaOn, publicOrigin, testBase } from './env.js';
import { graphProblem } from './logic/meta-post.js';

/**
 * The first review's permissions and nothing else: Meta refuses one the app doesn't visibly use. With a login
 * configuration set (SXC_META_CONFIG_ID), the configuration on Meta's side decides instead, and must match this list.
 */
export const META_SCOPES = Object.freeze(['business_management', 'pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'instagram_basic', 'instagram_content_publish']);
const GRAPH = 'https://graph.facebook.com';
const DIALOG = 'https://www.facebook.com';
const TIMEOUT_MS = 20_000;
const VIDEO_TIMEOUT_MS = 60_000;
/** What a Page's `tasks` must include for this person to post there. */
const POST_TASK = 'CREATE_CONTENT';

export class GraphFailure extends Error {
  /** @param {'token' | 'refused' | 'unsure' | 'gone'} kind @param {string} detail */
  constructor(kind, detail) { super(detail); this.kind = kind; this.detail = detail; }
}

/** @typedef {import('./env.js').MetaApp} App */
const hmac = (/** @type {App} */ app, /** @type {string} */ s) => createHmac('sha256', app.secret).update(s);
/** @param {string} a @param {string} b */
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

/** Meta's addresses for an app, as they must be typed into its settings. */
export function metaAddresses() {
  const o = (publicOrigin() || '').replace(/\/+$/, '');
  return { redirect: `${o}/meta/callback`, deauthorize: `${o}/meta/deauthorize`, deletion: `${o}/meta/data-deletion` };
}

/** Meta's consent screen for one connect. @param {App} app @param {string} state */
export function authorizeUrl(app, state) {
  const u = new URL(`${testBase('testMetaBase') || DIALOG}/${metaGraphVersion()}/dialog/oauth`);
  u.searchParams.set('client_id', app.id);
  u.searchParams.set('redirect_uri', metaAddresses().redirect);
  u.searchParams.set('state', state);
  u.searchParams.set('response_type', 'code');
  if (app.configId) u.searchParams.set('config_id', app.configId);
  else u.searchParams.set('scope', META_SCOPES.join(','));
  return u.toString();
}

/** Meta's signed_request (deauthorize, data deletion): who it is about, or null when this app's secret didn't sign it. @param {App} app @param {unknown} signed */
export function parseSignedRequest(app, signed) {
  const [sig, payload] = String(signed || '').split('.');
  if (!sig || !payload || !same(sig, hmac(app, payload).digest('base64url'))) return null;
  let v; try { v = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { return null; }
  if (!v || String(v.algorithm || '').toUpperCase() !== 'HMAC-SHA256' || !v.user_id) return null;
  return { user_id: String(v.user_id) };
}

/**
 * One Graph API call. GET sends `params` in the address, anything else as a form. A call made with a person's or a
 * Page's token also carries appsecret_proof, so a stolen token is no use without the app secret.
 * @param {App} app @param {'GET' | 'POST' | 'DELETE'} method @param {string} path @param {Record<string, string>} params @param {number} [timeoutMs]
 */
async function graph(app, method, path, params, timeoutMs = TIMEOUT_MS) {
  if (!metaOn()) throw new GraphFailure('refused', 'SimplexIT\'s Facebook and Instagram connection is switched off just now.');
  const all = { ...params, ...(params.access_token ? { appsecret_proof: hmac(app, params.access_token).digest('hex') } : {}) };
  const u = new URL(`${testBase('testMetaBase') || GRAPH}/${metaGraphVersion()}${path}`);
  /** @type {RequestInit} */ const init = { method, signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' };
  if (method === 'GET') for (const [k, v] of Object.entries(all)) u.searchParams.set(k, v);
  else init.body = new URLSearchParams(all);
  let res, body = null;
  try { res = await fetch(u, init); } catch (e) {
    throw new GraphFailure('unsure', /** @type {any} */ (e).name === 'TimeoutError' ? 'Meta took too long to answer.' : 'Meta couldn\'t be reached.');
  }
  try { body = await res.json(); } catch { throw new GraphFailure('unsure', 'Meta\'s answer couldn\'t be read.'); }
  if (!res.ok || !body || body.error) { const p = graphProblem(body && body.error, res.status); throw new GraphFailure(p.kind, p.detail); }
  return body;
}
const id = (/** @type {string} */ v) => encodeURIComponent(v);
/** @param {any} v @param {string} what */
const need = (v, what) => { if (!v) throw new GraphFailure('unsure', `Meta didn't say ${what}.`); return String(v); };

/** The code from Meta's screen, turned into a long-lived token and whose it is. @param {App} app @param {string} code */
export async function exchangeCode(app, code) {
  const who = { client_id: app.id, client_secret: app.secret };
  const short = await graph(app, 'GET', '/oauth/access_token', { ...who, redirect_uri: metaAddresses().redirect, code });
  const long = await graph(app, 'GET', '/oauth/access_token', { ...who, grant_type: 'fb_exchange_token', fb_exchange_token: need(short.access_token, 'who connected') });
  const userToken = need(long.access_token, 'who connected');
  const me = await graph(app, 'GET', '/me', { fields: 'id', access_token: userToken });
  return { userToken, fbUserId: need(me.id, 'who connected') };
}

/**
 * The Pages this person let the app post to, each with its token and its Instagram account when it has one.
 * @param {App} app @param {string} userToken @returns {Promise<{ id: string, name: string, token: string, instagram: { id: string, username: string } | null }[]>}
 */
export async function metaPages(app, userToken) {
  const pages = []; let after = '';
  for (let i = 0; i < 5; i++) {
    const r = await graph(app, 'GET', '/me/accounts', { fields: 'id,name,access_token,tasks,instagram_business_account{id,username}', limit: '100', access_token: userToken, ...(after ? { after } : {}) });
    for (const p of Array.isArray(r.data) ? r.data : []) {
      if (!p || !p.id || !p.access_token || (Array.isArray(p.tasks) && !p.tasks.includes(POST_TASK))) continue;
      const ig = p.instagram_business_account;
      pages.push({ id: String(p.id), name: String(p.name || p.id).slice(0, 200), token: String(p.access_token), instagram: ig && ig.id ? { id: String(ig.id), username: String(ig.username || '').slice(0, 100) } : null });
    }
    after = r.paging && r.paging.next && r.paging.cursors && r.paging.cursors.after ? String(r.paging.cursors.after) : '';
    if (!after) break;
  }
  return pages;
}

/** Does the Page's token still work? @param {App} app @param {string} pageId @param {string} token */
export async function checkPage(app, pageId, token) { await graph(app, 'GET', `/${id(pageId)}`, { fields: 'id,name', access_token: token }); }

/** Take back every permission this person gave this app, on every platform that shares it. Uses the app's own token, since the person's may have run out. @param {App} app @param {string} fbUserId */
export async function revoke(app, fbUserId) { await graph(app, 'DELETE', `/${id(fbUserId)}/permissions`, { access_token: `${app.id}|${app.secret}` }); }

/**
 * Everything up to the one call that makes the post public. A failure in here means nothing was posted, whatever
 * Meta answered; one inside the returned function may not.
 * @param {App} app @param {{ pageId: string, token: string }} c @param {import('./logic/meta-post.js').Post} post
 * @returns {Promise<() => Promise<{ postId: string, permalink: string }>>}
 */
export async function prepareFacebook(app, { pageId, token }, post) {
  const auth = { access_token: token };
  /** @type {Record<string, string>} */ const timing = post.when === 'draft' ? { published: 'false', unpublished_content_type: 'DRAFT' }
    : post.when === 'schedule' && post.scheduledFor ? { published: 'false', unpublished_content_type: 'SCHEDULED', scheduled_publish_time: String(Math.floor(post.scheduledFor.getTime() / 1000)) } : {};
  const done = (/** @type {any} */ v) => { const postId = need(v, 'whether it was posted'); return { postId, permalink: `https://www.facebook.com/${postId}` }; };
  if (post.kind === 'video') {
    return async () => done((await graph(app, 'POST', `/${id(pageId)}/videos`, { ...auth, ...timing, file_url: String(post.video), description: post.message }, VIDEO_TIMEOUT_MS)).id);
  }
  const media = [];
  for (const p of post.photos) {
    const r = await graph(app, 'POST', `/${id(pageId)}/photos`, { ...auth, url: p.url, published: 'false', ...(p.alt ? { alt_text_custom: p.alt } : {}), ...(post.when === 'schedule' ? { temporary: 'true' } : {}) });
    media.push(need(r.id, 'whether it took the picture'));
  }
  if (post.kind === 'story') return async () => done((await graph(app, 'POST', `/${id(pageId)}/photo_stories`, { ...auth, photo_id: media[0] })).post_id);
  return async () => done((await graph(app, 'POST', `/${id(pageId)}/feed`, { ...auth, ...timing, message: post.message, ...(post.link ? { link: post.link } : {}),
    ...(media.length ? { attached_media: JSON.stringify(media.map((m) => ({ media_fbid: m }))) } : {}) })).id);
}

/** Hand Instagram the media. Nothing is public until publishInstagram. @param {App} app @param {{ igId: string, token: string }} c @param {import('./logic/meta-post.js').Post} post @returns {Promise<string>} the container's id */
export async function prepareInstagram(app, { igId, token }, post) {
  const make = async (/** @type {Record<string, string>} */ p) => need((await graph(app, 'POST', `/${id(igId)}/media`, { access_token: token, ...p })).id, 'whether it took the media');
  const photo = (/** @type {{ url: string, alt: string }} */ p) => ({ image_url: p.url, ...(p.alt ? { alt_text: p.alt } : {}) });
  if (post.kind === 'reel') return make({ media_type: 'REELS', video_url: String(post.video), caption: post.message });
  if (post.kind === 'story') return make({ media_type: 'STORIES', ...(post.video ? { video_url: post.video } : { image_url: post.photos[0].url }) });
  if (post.photos.length === 1) return make({ ...photo(post.photos[0]), caption: post.message });
  const children = [];
  for (const p of post.photos) children.push(await make({ ...photo(p), is_carousel_item: 'true' }));
  return make({ media_type: 'CAROUSEL', children: children.join(','), caption: post.message });
}
/** Where Instagram is with the media: IN_PROGRESS, FINISHED, PUBLISHED, ERROR or EXPIRED. @param {App} app @param {string} container @param {string} token */
export async function instagramStatus(app, container, token) {
  return String((await graph(app, 'GET', `/${id(container)}`, { fields: 'status_code', access_token: token })).status_code || '');
}
/** Make it public. @param {App} app @param {{ igId: string, token: string }} c @param {string} container */
export async function publishInstagram(app, { igId, token }, container) {
  const postId = need((await graph(app, 'POST', `/${id(igId)}/media_publish`, { creation_id: container, access_token: token })).id, 'whether it was posted');
  let permalink = null; // its address is a nicety: failing to read it changes nothing
  try { permalink = String((await graph(app, 'GET', `/${id(postId)}`, { fields: 'permalink', access_token: token })).permalink || '') || null; } catch { permalink = null; }
  return { postId, permalink };
}

/** Has a scheduled Facebook post gone out? @param {App} app @param {string} postId @param {string} token @param {boolean} video */
export async function isPublished(app, postId, token, video) {
  const field = video ? 'published' : 'is_published';
  return (await graph(app, 'GET', `/${id(postId)}`, { fields: field, access_token: token }))[field] === true;
}
/** Change a Facebook post's words. @param {App} app @param {string} postId @param {string} token @param {string} message @param {boolean} video */
export async function editFacebook(app, postId, token, message, video) {
  await graph(app, 'POST', `/${id(postId)}`, { [video ? 'description' : 'message']: message, access_token: token });
}
/** Delete a Facebook post. Already gone counts as done. @param {App} app @param {string} postId @param {string} token */
export async function deleteFacebook(app, postId, token) {
  try { await graph(app, 'DELETE', `/${id(postId)}`, { access_token: token }); } catch (e) { if (!(e instanceof GraphFailure) || e.kind !== 'gone') throw e; }
}
