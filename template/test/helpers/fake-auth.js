// A stand-in for Supabase's sign-in service, holding only the calls lib/supabase-auth.js makes. For tests and `npm run dev`;
// nothing in production loads it. Links work once and refresh tokens rotate, as the real one's do.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

export async function startFakeAuth({ port = 0, lifeSeconds = 3600 } = {}) {
  const users = new Map(), access = new Map(), refresh = new Map(), links = new Map();
  const state = { down: false };
  const pub = (u) => ({ id: u.id, email: u.email, last_sign_in_at: u.last || null });
  const session = (u) => {
    u.last = new Date().toISOString();
    const body = Buffer.from(JSON.stringify({ sub: u.id, exp: Math.floor(Date.now() / 1000) + lifeSeconds, n: randomUUID() })).toString('base64url');
    const s = { access_token: `e30.${body}.x`, refresh_token: randomUUID(), user: pub(u) };
    access.set(s.access_token, u); refresh.set(s.refresh_token, u);
    return s;
  };
  const add = (email, password = null) => { const u = { id: randomUUID(), email, password }; users.set(email, u); return u; };
  const answer = (method, url, b, bearer) => {
    const path = url.pathname.replace('/auth/v1', '');
    if (path === '/token' && url.searchParams.get('grant_type') === 'password') { const u = users.get(b.email); return u && u.password && u.password === b.password ? [200, session(u)] : [400, { error_code: 'invalid_credentials' }]; }
    if (path === '/token') { const u = refresh.get(b.refresh_token); refresh.delete(b.refresh_token); return u ? [200, session(u)] : [400, { error_code: 'refresh_token_not_found' }]; }
    if (path === '/user') { const u = access.get(bearer); if (!u) return [403, { error_code: 'bad_jwt' }]; if (method === 'PUT') u.password = b.password; return [200, pub(u)]; }
    if (path === '/logout') { access.delete(bearer); return [204, null]; }
    if (path === '/admin/generate_link') { const u = users.get(b.email); if (!u) return [404, { error_code: 'user_not_found' }]; const t = randomUUID(); links.set(t, u); return [200, { ...pub(u), hashed_token: t }]; }
    if (path === '/admin/users') { if (users.has(b.email)) return [422, { error_code: 'email_exists' }]; return [200, pub(add(b.email))]; }
    if (path === '/verify') { const u = links.get(b.token_hash); links.delete(b.token_hash); return u ? [200, session(u)] : [403, { error_code: 'otp_expired' }]; }
    return [404, {}];
  };
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const [status, body] = state.down ? [503, {}] : answer(req.method, new URL(req.url, 'http://x'), raw ? JSON.parse(raw) : {}, String(req.headers.authorization || '').replace('Bearer ', ''));
    res.writeHead(status, { 'content-type': 'application/json' }).end(body ? JSON.stringify(body) : '');
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, add, users, links, state, stop: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
