// apiFetch: the only way a page calls its API. On a non-ok answer it THROWS an ApiError carrying the server's own
// code and message; it never returns null for a failure (PLATFORM-STANDARD §9). A network failure is its own error,
// never "nothing there". With `auth`, a 401 refreshes the sign-in once and retries (Restful's Supabase session);
// a 401 that stays a 401 sends the person to sign in, keeping where they were (UI-UX-STANDARD §2.11).
export class ApiError extends Error {
  constructor(status, body, fallback) {
    const b = body && typeof body === 'object' ? body : {};
    super(typeof b.message === 'string' ? b.message : typeof b.error === 'string' ? b.error : fallback || `Request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.code = typeof b.code === 'string' ? b.code : status === 0 ? 'NETWORK' : `HTTP_${status}`;
    this.body = body;
  }
}

/**
 * @param {{ product: string, loginPath?: string, auth?: { token: () => Promise<string | null> | string | null, refresh: () => Promise<boolean> },
 *   onSignedOut?: (next: string) => void, fetchImpl?: typeof fetch }} o
 */
export function createApi({ product, loginPath = '/login', auth = null, onSignedOut, fetchImpl } = {}) {
  const f = fetchImpl || ((...a) => fetch(...a));
  const toLogin = onSignedOut || ((next) => { if (location.pathname !== loginPath) location.assign(`${loginPath}?redirect=${encodeURIComponent(next)}`); });
  async function once(path, { method, body, headers }) {
    const init = { method, headers: { accept: 'application/json', ...(headers || {}) }, credentials: 'same-origin' };
    if (auth) { const t = await auth.token(); if (t) init.headers.authorization = `Bearer ${t}`; }
    if (body instanceof FormData) init.body = body;
    else if (method !== 'GET' && method !== 'HEAD') { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body ?? {}); }
    try { return await f(path, init); } catch { throw new ApiError(0, { code: 'NETWORK', message: `Couldn't reach ${product}. Check your connection and try again.` }); }
  }
  async function apiFetch(path, { method = 'GET', body, headers, redirectOn401 = true } = {}) {
    let res = await once(path, { method, body, headers });
    if (res.status === 401 && auth && await auth.refresh().catch(() => false)) res = await once(path, { method, body, headers });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { message: text.slice(0, 200) }; }
    if (res.status === 401 && redirectOn401) toLogin(location.pathname + location.search + location.hash);
    if (!res.ok) throw new ApiError(res.status, data);
    return data;
  }
  return { apiFetch, ApiError };
}
