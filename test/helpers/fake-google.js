// A stand-in for Google Business Profile (D55), shaped like the calls lib/google-business.js makes. It checks what
// Google would: the client's secret, a live access token, and that the profile is one this person can manage.
// Knobs: person, granted (the scopes ticked), profiles, reviews, postState, dead (refresh tokens no longer good),
// expired (access tokens no longer good), fail ({ on, method, status, error, how: 'hang' | 'garbage' | 'after' }, once each).
import http from 'node:http';

export async function fakeGoogle(client) {
  const g = {
    client, person: '5001', granted: 'openid https://www.googleapis.com/auth/business.manage', issued: 0, tokens: 0, postState: 'LIVE',
    /** @type {Record<string, any[]>} */ profiles: {
      a1: [{ name: 'locations/11', title: 'Harbor Kitchen', storefrontAddress: { addressLines: ['1 Dock St'], locality: 'Harborview', administrativeArea: 'LA' }, metadata: { hasVoiceOfMerchant: true } }],
      a2: [{ name: 'locations/22', title: 'Second Place', metadata: {} }, { name: 'locations/11', title: 'Harbor Kitchen', metadata: { hasVoiceOfMerchant: true } }],
    },
    /** @type {any[]} */ reviews: [], /** @type {any} */ hours: { regularHours: { periods: [{ openDay: 'MONDAY', openTime: { hours: 11 }, closeDay: 'MONDAY', closeTime: { hours: 22, minutes: 30 } }] } },
    /** @type {any[]} */ posts: [], /** @type {any[]} */ replies: [], /** @type {any[]} */ calls: [], /** @type {string[]} */ revoked: [], /** @type {Set<string>} */ dead: new Set(), /** @type {Set<string>} */ expired: new Set(),
    /** @type {any[]} */ fail: [], url: '', close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }),
  };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url || '/', 'http://x');
    let raw = ''; for await (const c of req) raw += c;
    const [, host, ...rest] = u.pathname.split('/'), path = `/${rest.join('/')}`, query = Object.fromEntries(u.searchParams);
    const isForm = host === 'oauth', body = isForm ? Object.fromEntries(new URLSearchParams(raw)) : raw ? JSON.parse(raw) : null;
    g.calls.push({ method: req.method, host, path, query, body });
    const send = (status, b) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    const no = (status, message, more = {}) => send(status, { error: { code: status, message, ...more } });
    const i = g.fail.findIndex((f) => f.on.test(path) && (!f.method || f.method === req.method));
    let after = false;
    if (i > -1) {
      const [f] = g.fail.splice(i, 1);
      if (f.how === 'hang') return req.socket.destroy();
      if (f.how === 'garbage') { res.writeHead(200); return res.end('<html>'); }
      if (f.how === 'after') after = true; else return send(f.status, f.body || { error: f.error });
    }
    const ok = (b) => (after ? req.socket.destroy() : send(200, b));
    if (isForm) {
      if (path === '/revoke') { g.revoked.push(body.token); return g.dead.has(body.token) ? send(400, { error: 'invalid_token' }) : ok({}); }
      if (body.client_id !== client.id || body.client_secret !== client.secret) return send(401, { error: 'invalid_client' });
      if (body.grant_type === 'authorization_code') {
        if (body.code !== 'good-code') return send(400, { error: 'invalid_grant' });
        const jwt = `x.${Buffer.from(JSON.stringify({ sub: g.person })).toString('base64url')}.x`;
        return ok({ access_token: 'unused', refresh_token: `refresh-${g.person}-${++g.issued}`, id_token: jwt, scope: g.granted, expires_in: 3599 });
      }
      if (g.dead.has(body.refresh_token) || !/^refresh-/.test(body.refresh_token)) return send(400, { error: 'invalid_grant' });
      return ok({ access_token: `access-${++g.tokens}`, expires_in: 3599 });
    }
    const token = /^Bearer (access-\d+)$/.exec(req.headers.authorization || '')?.[1];
    if (!token || g.expired.has(token)) return no(401, 'Request had invalid authentication credentials.', { status: 'UNAUTHENTICATED' });
    if (host === 'accounts') { const names = Object.keys(g.profiles), at = Number(query.pageToken || 0); return ok({ accounts: names.slice(at, at + 1).map((n) => ({ name: `accounts/${n}` })), ...(at + 1 < names.length ? { nextPageToken: String(at + 1) } : {}) }); }
    let x;
    if (host === 'info') {
      if ((x = /^\/accounts\/(\w+)\/locations$/.exec(path))) return query.readMask ? ok(g.profiles[x[1]]?.length ? { locations: g.profiles[x[1]] } : {}) : no(400, 'readMask is required');
      const l = Object.values(g.profiles).flat().find((p) => `/${p.name}` === path);
      if (!l) return no(403, 'The caller does not have permission', { status: 'PERMISSION_DENIED' });
      if (req.method === 'PATCH') { for (const k of query.updateMask.split(',')) g.hours[k] = body[k]; return ok({ name: l.name, ...body }); }
      return /Hours/.test(query.readMask) ? ok(g.hours) : ok(l);
    }
    if (!(x = /^\/accounts\/(\w+)\/locations\/(\w+)\/(.+)$/.exec(path)) || !g.profiles[x[1]]?.some((p) => p.name === `locations/${x[2]}`)) return no(403, 'The caller does not have permission', { status: 'PERMISSION_DENIED' });
    const parent = `accounts/${x[1]}/locations/${x[2]}`, tail = x[3];
    if (tail === 'reviews') return ok(g.reviews.length ? { reviews: g.reviews, averageRating: 4.5, totalReviewCount: 120, nextPageToken: query.pageToken ? undefined : 'page-2' } : {});
    if ((x = /^reviews\/([\w-]+)$/.exec(tail))) { const r = g.reviews.find((y) => y.reviewId === x[1]); return r ? ok(r) : no(404, 'Requested entity was not found.'); }
    if ((x = /^reviews\/([\w-]+)\/reply$/.exec(tail))) {
      if (!g.reviews.some((r) => r.reviewId === x[1])) return no(404, 'Requested entity was not found.');
      if (req.method === 'DELETE') { g.replies.push({ id: x[1], gone: true }); return ok({}); }
      g.replies.push({ id: x[1], comment: body.comment }); return ok({ comment: body.comment, updateTime: '2026-12-30T00:00:00Z', reviewReplyState: 'PENDING' });
    }
    if ((x = /^(localPosts|media)$/.exec(tail)) && req.method === 'POST') {
      const p = { ...body, what: tail, name: `${parent}/${tail}/p${g.posts.length + 1}`, ...(tail === 'media' ? { googleUrl: 'https://lh3.example/p' } : { state: g.postState, searchUrl: `https://local.example/${g.posts.length + 1}` }) };
      g.posts.push(p); return ok(p);
    }
    const p = g.posts.find((q) => q.name === `${parent}/${tail}`);
    if (!p || p.gone) return no(404, 'Requested entity was not found.');
    if (req.method === 'DELETE') { p.gone = true; return ok({}); }
    if (req.method === 'PATCH') { for (const k of query.updateMask.split(',')) p[k] = body[k]; return ok(p); }
    return ok({ ...p, state: g.postState });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  g.url = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  return g;
}
