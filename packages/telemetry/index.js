// @ts-check
// @simplexit/telemetry: the platform's side of telemetry (SimplexCore docs/TELEMETRY-DESIGN.md, D27).
//
// The platform's server adds up a few seconds of events in memory and sends SimplexCore only the counts: "3 visits from
// Google on phones". A visitor's address, the page's address and the referrer never leave this file; the address is used
// for the rate limit alone. Nothing here can fail a page or an order: every public method swallows its own trouble into
// `log`. If SimplexCore is down the counts wait up to 15 minutes and are then dropped, with a line in the log.
import { randomUUID } from 'node:crypto';

const NAME = /^[a-z][a-z0-9_-]{0,39}$/;
const ITEM = /^[A-Za-z0-9_-]{1,64}$/;
export const MAX_BODY = 1024;
/** Rows in one batch: well under the collector's 256 kB, whatever the ids look like. */
export const BATCH_ROWS = 600;
const MAX_KEYS = 20_000;
export const UNCOUNTED = 'uncounted';
export const PLATFORM_TENANT = '_platform';

const SEARCH = /(^|\.)(bing|duckduckgo|ecosia|qwant|startpage|yandex|baidu|brave)\.[a-z.]+$|(^|\.)search\.yahoo\.[a-z.]+$/;
const TAGS = { google: 'google', gbp: 'google', facebook: 'facebook', fb: 'facebook', instagram: 'instagram', ig: 'instagram', email: 'email', newsletter: 'email', qr: 'qr', powered_by: 'powered_by' };

/** @param {string} host */
const bare = (host) => String(host || '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '').replace(/^www\./, '');

/**
 * Where a visit came from, as one word. A tag on the link wins over the referring site.
 * @param {{ referrer?: string, tag?: string, ownHosts?: string[] }} o referrer: a hostname only
 * @returns {string | null} null when the referrer is one of the tenant's own hosts: the same visit going on
 */
export function sourceOf({ referrer = '', tag = '', ownHosts = [] }) {
  const ref = bare(referrer);
  if (ref && ownHosts.map(bare).includes(ref)) return null;
  const t = String(tag || '').toLowerCase();
  if (Object.hasOwn(TAGS, t)) return TAGS[/** @type {keyof typeof TAGS} */ (t)];
  if (!ref) return 'direct';
  if (!/^[a-z0-9.-]{1,253}$/.test(ref)) return 'unknown';
  if (/(^|\.)mail\.(google|yahoo)\.com$|(^|\.)outlook\.(live|office)\.com$/.test(ref)) return 'email';
  if (/(^|\.)google(\.[a-z]{2,3}){1,2}$/.test(ref)) return 'google';
  if (SEARCH.test(ref)) return 'other_search';
  if (/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/.test(ref)) return 'facebook';
  if (/(^|\.)instagram\.com$/.test(ref)) return 'instagram';
  return 'other_site';
}

/** @param {string} ua */
export function deviceOf(ua) {
  const s = String(ua || '');
  if (!s) return 'unknown';
  if (/iPad|Tablet|PlayBook|Silk(?!.*Mobile)|Android(?!.*Mobile)/i.test(s)) return 'tablet';
  if (/Mobi|iPhone|iPod|Android/i.test(s)) return 'phone';
  return /Windows|Macintosh|Linux|CrOS|X11/i.test(s) ? 'computer' : 'unknown';
}
/** Known bots, link previews and scripts. No user agent at all counts as one. @param {string} ua */
export function isBot(ua) {
  return !ua || /bot\b|bot[/;]|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|slack|discord|embedly|headless|lighthouse|pagespeed|curl|wget|python|node-fetch|axios|okhttp|java\/|go-http|monitor|uptime/i.test(ua);
}
/** The date where the tenant is. @param {Date} at @param {string} timeZone */
export function localDay(at, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** @param {any} headers @param {string} name */
const header = (headers, name) => { const v = typeof headers?.get === 'function' ? headers.get(name) : headers?.[name]; return String((Array.isArray(v) ? v[0] : v) || ''); };

/**
 * @typedef {{ id: string, timeZone: string, hosts?: string[] }} Tenant hosts: every domain of theirs
 * @typedef {{ pages: string[], taps?: string[], outcomes?: string[], adminPages?: string[], adminActions?: string[], roles?: string[] }} Names
 *   The platform's strict lists. A public event with a name that isn't here is dropped.
 */

/**
 * @param {{ url: string | null, product: string, key: string | null, names: Names,
 *   itemAllowed?: (tenantId: string, item: string) => boolean | Promise<boolean>,
 *   flushMs?: number, keepMs?: number, perMinute?: number, timeoutMs?: number,
 *   fetchImpl?: typeof fetch, now?: () => Date, log?: (m: string) => void, timers?: boolean }} o
 *   url: SimplexCore's address. No url or key: telemetry is off here, and every method does nothing.
 *   itemAllowed: is this item published for this tenant? Without it, item views are dropped.
 */
export function createTelemetry({ url, product, key, names, itemAllowed, flushMs = 10_000, keepMs = 15 * 60_000, perMinute = 120, timeoutMs = 8_000,
  fetchImpl = fetch, now = () => new Date(), log = (m) => console.warn(m), timers = true }) {
  const on = !!(url && key);
  const base = String(url || '').replace(/\/+$/, '');
  const lists = Object.fromEntries(['pages', 'taps', 'outcomes', 'adminPages', 'adminActions', 'roles'].map((k) => {
    const list = names[/** @type {keyof Names} */ (k)] || [];
    for (const n of list) if (!NAME.test(n)) throw new Error(`telemetry: "${n}" in ${k} must be lower case letters, digits, - or _`);
    return [k, new Set(list)];
  }));

  /** @type {Map<string, any>} */ let counts = new Map();
  /** @type {Array<{ batch: string, rows: any[], since: number }>} */ let waiting = [];
  /** @type {Promise<void> | null} */ let sending = null;
  let dropped = 0;
  /** @type {Map<string, number>} */ let hits = new Map();
  let minute = 0;

  /** @param {any} row */
  function add(row, n = 1, units = 0) {
    const k = JSON.stringify(row);
    const have = counts.get(k);
    if (have) { have.n += n; if (units) have.units += units; return; }
    if (counts.size >= MAX_KEYS) { dropped += n; return; }
    counts.set(k, { ...row, n, ...(units ? { units } : {}) });
  }
  const limited = (/** @type {string} */ address) => {
    const m = Math.floor(now().getTime() / 60_000);
    if (m !== minute) { minute = m; hits = new Map(); }
    const n = (hits.get(address) || 0) + 1;
    if (hits.size < 50_000 || hits.has(address)) hits.set(address, n);
    return n > perMinute;
  };

  /** Is this request one whose visits are counted? @param {any} headers */
  const counted = (headers) => header(headers, 'sec-gpc') !== '1' && !isBot(header(headers, 'user-agent'));

  /**
   * One browser event, framework-free. Returns nothing about what it decided: the answer to a browser is always 204.
   * @param {{ body: unknown, headers: any, address: string, tenant: Tenant | null, staff?: boolean }} o
   *   tenant: from the domain, null when it isn't live. staff: a signed-in preview, never counted.
   */
  async function accept({ body, headers, address, tenant, staff = false }) {
    try {
      if (!on || !tenant || staff || !counted(headers) || limited(address)) return;
      let b = body;
      if (typeof b === 'string') { if (Buffer.byteLength(b) > MAX_BODY) return; b = JSON.parse(b); }
      const e = /** @type {any} */ (b);
      if (!e || e.v !== 1 || !lists.pages.has(e.p)) return;
      const row = { tenant: tenant.id, surface: 'site', day: localDay(now(), tenant.timeZone) };
      if (e.e === 'page_view') {
        const device = deviceOf(header(headers, 'user-agent'));
        add({ ...row, event: 'page_view', page: e.p, device });
        const source = e.n === true ? sourceOf({ referrer: e.r, tag: e.s, ownHosts: tenant.hosts || [] }) : null;
        if (source) add({ ...row, event: 'visit', page: e.p, source, device });
      } else if (e.e === 'item_view') {
        if (typeof e.i !== 'string' || !ITEM.test(e.i) || !itemAllowed || !(await itemAllowed(tenant.id, e.i))) return;
        add({ ...row, event: 'item_view', page: e.p, item: e.i });
      } else if (e.e === 'action' && lists.taps.has(e.a)) add({ ...row, event: 'action', page: e.p, action: e.a });
    } catch (err) { if (!(err instanceof SyntaxError)) log(`telemetry: an event was not counted (${/** @type {Error} */ (err).name})`); }
  }

  /**
   * The public POST /e, for Express 4 or 5. Mount it before any JSON body parser, or after one: both work.
   * @param {{ tenantOf: (req: any) => Tenant | null | Promise<Tenant | null>, isStaff?: (req: any) => boolean, addressOf?: (req: any) => string }} o
   */
  function handler({ tenantOf, isStaff = () => false, addressOf = (req) => req.ip || '' }) {
    return async (/** @type {any} */ req, /** @type {any} */ res) => {
      try {
        const body = req.body !== undefined && req.body !== null && Object.keys(req.body).length ? req.body : await readBody(req);
        if (body !== null) await accept({ body, headers: req.headers, address: addressOf(req), tenant: await tenantOf(req), staff: isStaff(req) });
      } catch (err) { log(`telemetry: an event was not counted (${/** @type {Error} */ (err).name})`); }
      res.statusCode = 204; res.setHeader('Cache-Control', 'no-store'); res.end();
    };
  }

  /** @param {Tenant} tenant @param {string} surface @param {(row: any) => void} fn */
  const safely = (tenant, surface, fn) => {
    if (!on) return;
    try { fn({ tenant: tenant.id, surface, day: localDay(now(), tenant.timeZone) }); } catch (e) { log(`telemetry: a count was lost (${/** @type {Error} */ (e).message})`); }
  };

  const timer = on && timers ? setInterval(() => { flush(); }, flushMs) : null;
  if (timer) timer.unref();

  return {
    on, accept, handler, counted,
    /**
     * An order, a request or a sign-up that just succeeded. Call it once, only when the record is new.
     * @param {Tenant} tenant @param {string} name @param {{ headers?: any }} [o] the request's headers: an uncounted browser's order is still an order
     */
    outcome(tenant, name, { headers } = {}) {
      safely(tenant, 'site', (row) => {
        if (!lists.outcomes.has(name)) throw new Error(`"${name}" isn't one of this platform's outcomes`);
        add({ ...row, event: 'action', action: name, ...(headers && !counted(headers) ? { source: UNCOUNTED } : {}) });
      });
    },
    /** The items of a new order: one order each, however many plates. @param {Tenant} tenant @param {Array<{ id: string, quantity: number }>} items */
    itemsOrdered(tenant, items) {
      safely(tenant, 'site', (row) => {
        /** @type {Map<string, number>} */ const plates = new Map();
        for (const i of items) if (ITEM.test(i.id) && Number.isInteger(i.quantity) && i.quantity > 0) plates.set(i.id, (plates.get(i.id) || 0) + i.quantity);
        for (const [item, units] of plates) add({ ...row, event: 'item_ordered', item }, 1, units);
      });
    },
    /** An admin page was opened. The tenant and role come from the session, never the browser. @param {Tenant} tenant @param {string} role @param {string} page */
    adminPage(tenant, role, page) {
      if (lists.adminPages.has(page) && lists.roles.has(role)) safely(tenant, 'admin', (row) => add({ ...row, event: 'page_view', page, role }));
    },
    /** A key admin action succeeded. @param {Tenant} tenant @param {string} role @param {string} name */
    adminAction(tenant, role, name) {
      if (lists.adminActions.has(name) && lists.roles.has(role)) safely(tenant, 'admin', (row) => add({ ...row, event: 'action', action: name, role }));
    },
    /**
     * Close a finished day: every tracked tenant, with the platform's own database totals, those with nothing included.
     * Throws when SimplexCore didn't take it, so the platform's nightly job can try again. Safe to repeat.
     * @param {string} day @param {Array<{ tenant: string, totals: Record<string, number>, items?: Array<{ id: string, name: string, orderable?: boolean }> }>} tenants
     */
    async closeDay(day, tenants) {
      if (!on) return;
      await flush();
      const res = await call('PUT', `/collect/v1/days/${product}/${day}`, { v: 1, tenants });
      if (!res.ok) throw new Error(`telemetry: closing ${day} was not saved (HTTP ${res.status})`);
    },
    /** One tenant's website report for the platform's admin page. Throws when it can't be read: say so, never show 0. @param {string} tenantId @param {number} days */
    async report(tenantId, days) {
      const res = await call('GET', `/feed/v1/traffic/${product}/${encodeURIComponent(tenantId)}?days=${days}`);
      if (!res.ok) throw new Error(`telemetry: the report could not be read (HTTP ${res.status})`);
      return res.json();
    },
    flush,
    /** Send what is left, at shutdown. */
    async stop() { if (timer) clearInterval(timer); await flush(); },
    stats: () => ({ on, counting: counts.size, waiting: waiting.length, dropped }),
  };

  /** @param {string} method @param {string} path @param {unknown} [body] */
  function call(method, path, body) {
    return fetchImpl(`${base}${path}`, { method, signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
      headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  }

  /** Send everything counted so far. A batch keeps its id until it is taken, so sending it twice counts it once. */
  function flush() {
    if (!on) return Promise.resolve();
    // A flush asked for during another waits for it, then sends what arrived since.
    if (sending) return sending.then(() => (counts.size ? flush() : undefined));
    sending = send().catch((e) => log(`telemetry: ${e.message}`)).finally(() => { sending = null; });
    return sending;
  }
  async function send() {
    const at = now().getTime();
    const rows = [...counts.values()];
    counts = new Map();
    for (let i = 0; i < rows.length; i += BATCH_ROWS) waiting.push({ batch: randomUUID(), rows: rows.slice(i, i + BATCH_ROWS), since: at });
    const old = waiting.filter((b) => at - b.since > keepMs);
    if (old.length) { waiting = waiting.filter((b) => !old.includes(b)); lose(old, 'SimplexCore was out of reach for too long'); }
    while (waiting.length) {
      const b = waiting[0];
      let status = 0;
      try { status = (await call('POST', `/collect/v1/counts/${product}`, { v: 1, batch: b.batch, rows: b.rows })).status; } catch { /* unreachable: keep it */ }
      if (status === 200 || status === 202) { waiting.shift(); continue; }
      if (status === 0 || status === 429 || status >= 500) return; // the next flush tries again, with the same id
      waiting.shift();
      lose([b], `SimplexCore refused them (HTTP ${status})`);
    }
  }
  /** @param {Array<{ rows: any[] }>} list @param {string} why */
  function lose(list, why) {
    const n = list.reduce((a, b) => a + b.rows.reduce((/** @type {number} */ x, r) => x + r.n, 0), 0);
    dropped += n;
    log(`telemetry: dropped ${n} counts: ${why}`);
  }
}

/** The body as text, or null when it is over the limit. @param {any} req @returns {Promise<string | null>} */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; /** @type {Buffer[]} */ const parts = [];
    req.on('data', (/** @type {Buffer} */ d) => { size += d.length; if (size <= MAX_BODY) parts.push(d); });
    req.on('end', () => resolve(size > MAX_BODY ? null : Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}
