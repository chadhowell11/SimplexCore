// apiFetch: the only way pages call /api. On a non-ok answer it THROWS an ApiError carrying the server's own
// message; it never returns null for a failure. A 401 sends the person to sign in.
export class ApiError extends Error {
  constructor(status, body) {
    const b = body && typeof body === 'object' ? body : {};
    super(typeof b.message === 'string' ? b.message : `Request failed (${status})`);
    this.status = status;
    this.code = typeof b.code === 'string' ? b.code : `HTTP_${status}`;
    this.body = body;
  }
}
export function toLogin() {
  if (location.pathname === '/login') return;
  location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
}
export async function apiFetch(path, { method = 'GET', body, redirectOn401 = true } = {}) {
  const init = { method, headers: { accept: 'application/json' }, credentials: 'same-origin' };
  if (method !== 'GET') { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body ?? {}); }
  let res;
  try { res = await fetch(path, init); } catch {
    throw new ApiError(0, { code: 'NETWORK', message: "Couldn't reach SimplexCore. Check your connection and try again." });
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { message: text.slice(0, 200) }; }
  if (res.status === 401 && redirectOn401) toLogin();
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}
