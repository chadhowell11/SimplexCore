// A stand-in for Meta (D31), shaped like the calls lib/meta.js makes. It also checks what Meta would: the app secret,
// appsecret_proof on every call made with a token, and that each token belongs to the thing it is used on.
// Knobs: apps ({ id: secret }), code, fbUserId, pages, pageSize, status (what Instagram says of new media),
// fail (path pattern → a Graph error, or 'hang' / 'garbage'), used once each unless sticky.
import http from 'node:http';
import { createHmac } from 'node:crypto';

export async function fakeMeta(apps) {
  const m = {
    apps, code: 'good-code', fbUserId: '10001', pageSize: 2, status: 'FINISHED',
    pages: [
      { id: '111', name: 'Harbor Kitchen', access_token: 'page-token-111', tasks: ['CREATE_CONTENT', 'MANAGE'], instagram_business_account: { id: 'ig-111', username: 'harborkitchen' } },
      { id: '222', name: 'Second Page', access_token: 'page-token-222', tasks: ['CREATE_CONTENT'] },
      { id: '333', name: 'Read Only Page', access_token: 'page-token-333', tasks: ['ANALYZE'] },
    ],
    /** @type {{ on: RegExp, method?: string, error?: any, status?: number, how?: 'hang' | 'garbage' | 'after', sticky?: boolean }[]} */ fail: [],
    /** @type {any[]} */ posts: [], /** @type {any[]} */ containers: [], /** @type {any[]} */ photos: [], /** @type {any[]} */ edits: [], /** @type {string[]} */ deleted: [], /** @type {string[]} */ revoked: [], /** @type {any[]} */ calls: [],
    scheduledOut: false, url: '', close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }),
  };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url || '/', 'http://x');
    let raw = ''; for await (const c of req) raw += c;
    const p = { ...Object.fromEntries(u.searchParams), ...Object.fromEntries(new URLSearchParams(raw)) };
    const version = /^\/(v\d+\.\d+)/.exec(u.pathname)?.[1]; const path = u.pathname.replace(/^\/v\d+\.\d+/, '');
    m.calls.push({ method: req.method, path, params: p, version });
    const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    const no = (code, message, status = 400, more = {}) => send(status, { error: { code, message, ...more } });
    const i = m.fail.findIndex((f) => f.on.test(path) && (!f.method || f.method === req.method));
    let after = false;
    if (i > -1) {
      const f = m.fail[i]; if (!f.sticky) m.fail.splice(i, 1);
      if (f.how === 'hang') return req.socket.destroy();
      if (f.how === 'garbage') { res.writeHead(502); return res.end('<html>'); }
      if (f.how === 'after') after = true; // does the work, then the line drops
      else return send(f.status || 400, { error: f.error });
    }
    const ok = (body) => (after ? req.socket.destroy() : send(200, body));
    if (path === '/oauth/access_token') {
      if (m.apps[p.client_id] !== p.client_secret) return no(101, 'Error validating client secret.');
      if (p.grant_type === 'fb_exchange_token') return ok({ access_token: `long-${m.fbUserId}-${p.client_id}` });
      return p.code === m.code ? ok({ access_token: 'short' }) : no(100, 'Invalid verification code format.');
    }
    if (!Object.values(m.apps).some((s) => createHmac('sha256', s).update(p.access_token || '').digest('hex') === p.appsecret_proof)) return no(100, 'Invalid appsecret_proof provided in the API argument');
    if (path === '/me') return ok({ id: m.fbUserId });
    if (path === '/me/accounts') {
      const start = p.after ? Number(p.after) : 0, more = start + m.pageSize < m.pages.length;
      return ok({ data: m.pages.slice(start, start + m.pageSize), paging: { cursors: { after: String(start + m.pageSize) }, ...(more ? { next: 'https://graph.example/next' } : {}) } });
    }
    let x;
    if ((x = /^\/(\w+)\/permissions$/.exec(path)) && req.method === 'DELETE') { if (!Object.entries(m.apps).some(([a, s]) => p.access_token === `${a}|${s}`)) return no(190, 'bad app token'); m.revoked.push(x[1]); return ok({ success: true }); }
    const page = m.pages.find((q) => q.access_token === p.access_token);
    if (!page) return no(190, 'Error validating access token');
    const ig = page.instagram_business_account?.id;
    if ((x = /^\/([\w-]+)\/(photos|feed|videos|photo_stories|media|media_publish)$/.exec(path)) && req.method === 'POST') {
      const [, owner, what] = x;
      if (owner !== (what.startsWith('media') ? ig : page.id)) return no(10, 'That is not yours');
      if (what === 'photos') { const id = `photo${m.photos.length + 1}`; m.photos.push({ ...p, id }); return ok({ id }); }
      if (what === 'media') { const id = `c${m.containers.length + 1}`; m.containers.push({ ...p, id, status: m.status }); return ok({ id }); }
      if (what === 'media_publish') {
        const c = m.containers.find((q) => q.id === p.creation_id);
        if (!c || c.status !== 'FINISHED') return no(9007, 'Media ID is not available');
        c.status = 'PUBLISHED';
      }
      const id = what === 'feed' || what === 'photo_stories' ? `${page.id}_${m.posts.length + 1}` : `m${m.posts.length + 1}`;
      m.posts.push({ ...p, what, id }); return ok(what === 'photo_stories' ? { success: true, post_id: id } : { id });
    }
    if ((x = /^\/([\w-]+)$/.exec(path))) {
      if (x[1] === page.id) return ok({ id: page.id, name: page.name });
      const c = m.containers.find((q) => q.id === x[1]); if (c) return ok({ id: c.id, status_code: c.status });
      const post = m.posts.find((q) => q.id === x[1]);
      if (!post || m.deleted.includes(post.id)) return no(100, 'Object does not exist', 400, { error_subcode: 33 });
      if (req.method === 'GET') return ok({ id: post.id, is_published: m.scheduledOut, published: m.scheduledOut, permalink: `https://www.instagram.com/p/${post.id}/` });
      if (req.method === 'DELETE') { m.deleted.push(post.id); return ok({ success: true }); }
      m.edits.push({ id: post.id, ...p }); return ok({ success: true });
    }
    return no(803, `unknown path ${path}`, 404);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  m.url = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  return m;
}
/** Meta's signed_request, as Meta makes it. @param {string} secret @param {any} payload */
export function signRequest(secret, payload) {
  const p = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', issued_at: 0, ...payload })).toString('base64url');
  return `${createHmac('sha256', secret).update(p).digest('base64url')}.${p}`;
}
