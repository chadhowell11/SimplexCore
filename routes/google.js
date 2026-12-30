// @ts-check
// Google Business Profile's addresses (D55):
//   /gbp/callback                people's browsers, back from Google. The state is ours and works once.
//   /gbp/v1/:product/:tenant/...  a platform's server, with its own key (SXC_GBP_KEY_<PRODUCT>), checked before the
//     body is read. The platform checks that whoever is asking may act for this tenant. Anything that shows on Google
//     must say `approved: true`: a person at the business approved exactly this (Google's policy, and our application).
import express, { Router } from 'express';
import { HttpError } from '../lib/errors.js';
import { readHours, readPost, readReply } from '../lib/logic/google-post.js';
import * as store from '../lib/google-store.js';
import { requireGbpKey } from './feed.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
/** @type {import('express').RequestHandler} */
const approved = (req, _res, next) => next(req.body && req.body.approved === true ? undefined
  : new HttpError(400, 'APPROVAL_NEEDED', 'Send approved: true once a person at the business has approved exactly this. Nothing was sent.'));
/** @template {{ ok: boolean }} T @param {T} r @returns {Extract<T, { ok: true }>} */
function valid(r) { if (!r.ok) throw new HttpError(400, 'VALIDATION', /** @type {any} */ (r).message); return /** @type {any} */ (r); }

export function googleRoutes() {
  const r = Router();
  r.get('/callback', wrap(async (req, res) => {
    const to = await store.finishConnect({ state: req.query.state, code: req.query.code, error: req.query.error });
    res.set('Cache-Control', 'no-store');
    if (!to) return res.status(400).type('text/plain').send('SimplexIT: this Connect link was already used or has run out. Go back to your admin page and press Connect Google again.\n');
    return res.redirect(303, to);
  }));

  const v1 = Router({ mergeParams: true });
  const json = express.json({ limit: '64kb' });
  const at = (/** @type {import('express').Request} */ req) => /** @type {const} */ ([String(req.params.product), String(req.params.tenant)]);
  v1.get('/connection', wrap(async (req, res) => res.json(await store.connection(...at(req)))));
  v1.delete('/connection', wrap(async (req, res) => { const { disconnected, removed_on_google } = await store.disconnect(...at(req)); res.json({ disconnected, removed_on_google }); }));
  v1.post('/connection/check', wrap(async (req, res) => res.json(await store.checkConnection(...at(req)))));
  v1.post('/connect', json, wrap(async (req, res) => res.json(await store.startConnect(...at(req), req.body && req.body.return_url))));
  v1.post('/connect/confirm', json, wrap(async (req, res) => res.json(await store.confirmConnect(...at(req), req.body && req.body.code))));
  v1.get('/locations', wrap(async (req, res) => res.json({ locations: await store.listLocations(...at(req)) })));
  v1.put('/location', json, wrap(async (req, res) => res.json(await store.chooseLocation(...at(req), req.body && req.body.location_id))));

  v1.get('/reviews', wrap(async (req, res) => {
    const page = req.query.page_token === undefined ? '' : req.query.page_token;
    if (typeof page !== 'string' || page.length > 2000) throw new HttpError(400, 'VALIDATION', 'page_token must be the next_page_token of the page before.');
    res.json(await store.listReviews(...at(req), page));
  }));
  v1.get('/reviews/:review', wrap(async (req, res) => res.json({ review: await store.getReview(...at(req), String(req.params.review)) })));
  v1.put('/reviews/:review/reply', json, approved, wrap(async (req, res) => res.json({ reply: await store.replyTo(...at(req), String(req.params.review), valid(readReply(req.body.comment)).comment) })));
  v1.delete('/reviews/:review/reply', wrap(async (req, res) => { await store.removeReply(...at(req), String(req.params.review)); res.json({ reply: null }); }));

  v1.get('/hours', wrap(async (req, res) => res.json(await store.getHours(...at(req)))));
  v1.put('/hours', json, approved, wrap(async (req, res) => res.json(await store.setHours(...at(req), valid(readHours(req.body))))));

  v1.post('/posts', json, approved, wrap(async (req, res) => {
    const out = await store.publish(...at(req), valid(readPost(req.body)).post);
    res.status(out.post.state === 'processing' || out.post.state === 'sending' ? 202 : 200).json(out);
  }));
  v1.get('/posts/:ref', wrap(async (req, res) => res.json({ post: await store.readPostState(...at(req), String(req.params.ref)) })));
  v1.patch('/posts/:ref', json, approved, wrap(async (req, res) => res.json({ post: await store.editPost(...at(req), String(req.params.ref), req.body.message) })));
  v1.delete('/posts/:ref', wrap(async (req, res) => res.json({ post: await store.deletePost(...at(req), String(req.params.ref)) })));
  r.use('/v1/:product/:tenant', requireGbpKey, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, v1);
  r.use((req, _res, next) => next(new HttpError(404, 'NOT_FOUND', `No such address: ${req.method} ${req.originalUrl.split('?')[0]}`)));
  return r;
}
