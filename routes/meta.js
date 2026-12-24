// @ts-check
// Meta (D31, docs/META-DESIGN.md §4), in two halves:
//   /meta/callback, /deauthorize, /data-deletion, /deletion/:code   Meta and people's browsers. The state is ours and
//     works once; Meta's own calls carry a signature made with the app's secret.
//   /meta/v1/:product/:tenant/...   a platform's server, with its own key (SXC_META_KEY_<PRODUCT>), checked before the
//     body is read. The platform checks that whoever is asking may act for this tenant, and that a person approved
//     the post.
// GET /meta itself is the console's page.
import express, { Router } from 'express';
import { HttpError } from '../lib/errors.js';
import { publicOrigin } from '../lib/env.js';
import { readPost } from '../lib/logic/meta-post.js';
import * as store from '../lib/meta-store.js';
import { requireMetaKey } from './feed.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
/** @param {import('express').Response} res @param {number} status @param {string} text */
const plain = (res, status, text) => res.status(status).set('Cache-Control', 'no-store').type('text/plain; charset=utf-8').send(`SimplexIT: ${text}\n`);

/** @param {{ waitMs?: number, pollMs?: number }} [wait] tests only */
export function metaRoutes(wait) {
  const r = Router();
  r.get('/callback', wrap(async (req, res) => {
    const to = await store.finishConnect({ state: req.query.state, code: req.query.code, error: req.query.error });
    if (!to) return plain(res, 400, 'this Connect link was already used or has run out. Go back to your admin page and press Connect Facebook again.');
    return res.set('Cache-Control', 'no-store').redirect(303, to);
  }));

  const signed = express.urlencoded({ extended: false, limit: '16kb' });
  const whoSigned = async (/** @type {import('express').Request} */ req) => {
    const who = await store.whoSigned(req.body && req.body.signed_request);
    if (!who) throw new HttpError(400, 'BAD_SIGNATURE', 'This request isn\'t signed by Meta for one of our apps.');
    return who;
  };
  r.post('/deauthorize', signed, wrap(async (req, res) => {
    const { connections } = await store.forgetPerson(await whoSigned(req), { history: false });
    console.log(`[meta] deauthorized: ${connections} connection(s) forgotten`);
    res.json({ ok: true });
  }));
  r.post('/data-deletion', signed, wrap(async (req, res) => {
    const { code, connections } = await store.forgetPerson(await whoSigned(req), { history: true });
    console.log(`[meta] data deletion: ${connections} connection(s) forgotten`);
    res.json({ url: `${(publicOrigin() || '').replace(/\/+$/, '')}/meta/deletion/${code}`, confirmation_code: code });
  }));
  r.get('/deletion/:code', wrap(async (req, res) => {
    const d = await store.deletion(String(req.params.code));
    if (!d) return plain(res, 404, 'there is no deletion request with that code.');
    return plain(res, 200, `deletion request ${d.code} was completed on ${new Date(d.done_at).toISOString().slice(0, 10)}. We deleted our connection to your Facebook account and Pages, and our record of the posts made through it. Posts already on Facebook or Instagram stay there until you remove them. Questions: https://simplexit.ai/data-deletion.html`);
  }));

  const v1 = Router({ mergeParams: true });
  const json = express.json({ limit: '64kb' });
  const at = (/** @type {import('express').Request} */ req) => /** @type {const} */ ([String(req.params.product), String(req.params.tenant)]);
  v1.get('/connection', wrap(async (req, res) => res.json(await store.connection(...at(req)))));
  v1.delete('/connection', wrap(async (req, res) => { const { disconnected, removed_on_meta } = await store.disconnect(...at(req)); res.json({ disconnected, removed_on_meta }); }));
  v1.post('/connection/check', wrap(async (req, res) => res.json(await store.checkConnection(...at(req)))));
  v1.post('/connect', json, wrap(async (req, res) => res.json(await store.startConnect(...at(req), req.body && req.body.return_url))));
  v1.post('/connect/confirm', json, wrap(async (req, res) => res.json(await store.confirmConnect(...at(req), req.body && req.body.code))));
  v1.get('/pages', wrap(async (req, res) => res.json({ pages: await store.listPages(...at(req)) })));
  v1.put('/page', json, wrap(async (req, res) => res.json(await store.choosePage(...at(req), req.body && req.body.page_id))));
  v1.post('/posts', json, wrap(async (req, res) => {
    const p = readPost(req.body, new Date());
    if (!p.ok) throw new HttpError(400, 'VALIDATION', p.message);
    const out = await store.publish(...at(req), p.post, wait);
    res.status(out.post.state === 'processing' || out.post.state === 'sending' ? 202 : 200).json(out);
  }));
  v1.get('/posts/:ref', wrap(async (req, res) => res.json({ post: await store.readPostState(...at(req), String(req.params.ref)) })));
  v1.patch('/posts/:ref', json, wrap(async (req, res) => res.json({ post: await store.editPost(...at(req), String(req.params.ref), req.body && req.body.message) })));
  v1.delete('/posts/:ref', wrap(async (req, res) => res.json({ post: await store.deletePost(...at(req), String(req.params.ref)) })));
  r.use('/v1/:product/:tenant', requireMetaKey, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, v1);
  r.use('/v1', (req, _res, next) => next(new HttpError(404, 'NOT_FOUND', `No such address: ${req.method} ${req.originalUrl.split('?')[0]}`)));
  return r;
}
