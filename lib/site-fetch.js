// @ts-check
// Fetching a website address a person typed (or that Google lists), for the Presence Score (D11). Ported from
// Restful's lib/brand-website.js: every connection is checked at connect time (no private, loopback or link-local
// address, including after a redirect or a DNS change), only http(s) on the usual ports, a fresh connection each time,
// with a time and size limit. A site we couldn't read is the site's failure (SiteError, said in words), never "empty".
import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns';
import { isIP } from 'node:net';
import { gunzipSync, brotliDecompressSync, inflateSync } from 'node:zlib';
import { HttpError } from './errors.js';

export const LIMITS = Object.freeze({ htmlBytes: 2_000_000, pictureBytes: 8_000_000, redirects: 4, timeoutMs: 8000 });
const UA = 'Mozilla/5.0 (compatible; SimplexPresence/1.0)';

/** A site that couldn't be read, and why in words. */
export class SiteError extends Error {
  /** @param {URL} url @param {string} why */
  constructor(url, why) { super(`Couldn't read ${url.origin}: ${why}`); this.why = why; this.url = url; }
}

/** True for an address the server must never fetch. @param {string} ip */
export function isPrivateAddress(ip) {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s) || /^64:ff9b::(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (mapped) return isPrivateAddress(mapped[1]);
    if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(s)) return true;
    return s === '::' || s === '::1' || /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || /^ff/.test(s) || s.startsWith('2001:db8') || s.startsWith('100::');
  }
  return true;
}

/** A dns.lookup that refuses private addresses, so the check holds for the address actually connected to. @param {{ allowPrivate?: boolean, resolve?: typeof dnsLookup }} o */
export function guardedLookup({ allowPrivate = false, resolve = dnsLookup } = {}) {
  return (/** @type {string} */ host, /** @type {any} */ opts, /** @type {Function} */ cb) => {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    resolve(host, { all: true }, (/** @type {any} */ err, /** @type {any} */ addrs) => {
      if (err) return cb(err);
      const list = /** @type {{ address: string, family: number }[]} */ (addrs);
      const ok = allowPrivate ? list : list.filter((a) => !isPrivateAddress(a.address));
      if (!ok.length) { const e = /** @type {any} */ (new Error(`${host} resolves to a private address`)); e.code = 'PRIVATE_ADDRESS'; return cb(e); }
      if (opts && opts.all) return cb(null, ok);
      return cb(null, ok[0].address, ok[0].family);
    });
  };
}

/** A typed address as a URL we may fetch, or a 400 that says why not. @param {unknown} raw */
export function siteUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) throw new HttpError(400, 'VALIDATION', 'Enter the website address.');
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`); } catch { throw new HttpError(400, 'VALIDATION', `${s.slice(0, 80)} isn't a website address (for example blueheron.com).`); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new HttpError(400, 'VALIDATION', 'Use an http:// or https:// address.');
  if (u.username || u.password) throw new HttpError(400, 'VALIDATION', 'Leave the user name and password out of the address.');
  if (isIP(u.hostname.replace(/^\[|\]$/g, '')) || !u.hostname.includes('.')) throw new HttpError(400, 'VALIDATION', 'Use the website\'s name (for example blueheron.com), not a bare address.');
  return u;
}

/** @param {URL} url @param {{ allowPrivate?: boolean, resolve?: typeof dnsLookup, ports?: boolean, deadline: number, accept?: string, maxBytes?: number }} o */
async function get(url, o) {
  let cur = url;
  for (let hop = 0; hop <= LIMITS.redirects; hop++) {
    if (!o.ports && cur.port && cur.port !== '80' && cur.port !== '443') throw new SiteError(cur, 'it uses an unusual port');
    const res = await once(cur, o);
    if (res.status >= 300 && res.status < 400 && res.location) {
      let next;
      try { next = new URL(res.location, cur); } catch { throw new SiteError(cur, 'it redirected to an address that isn\'t valid'); }
      if (next.protocol !== 'https:' && next.protocol !== 'http:') throw new SiteError(cur, 'it redirected away from the web');
      cur = next; continue;
    }
    if (res.status < 200 || res.status >= 300) throw new SiteError(cur, `it answered ${res.status}`);
    return { url: cur, type: res.type, body: res.body, cut: res.cut === true, robots: res.robots || '', lastModified: res.lastModified || '' };
  }
  throw new SiteError(url, 'it redirected too many times');
}

/** @param {URL} url @param {{ allowPrivate?: boolean, resolve?: typeof dnsLookup, deadline: number, accept?: string, maxBytes?: number }} o
 * @returns {Promise<{ status: number, location: string, type: string, body: Buffer, cut?: boolean, robots?: string, lastModified?: string }>} */
function once(url, o) {
  return new Promise((resolve, reject) => {
    const left = o.deadline - Date.now();
    if (left <= 0) return reject(new SiteError(url, 'it took too long'));
    const max = o.maxBytes || LIMITS.htmlBytes;
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(url, {
      method: 'GET', agent: false, lookup: /** @type {any} */ (guardedLookup({ allowPrivate: o.allowPrivate, resolve: o.resolve })), timeout: left,
      headers: { 'user-agent': UA, accept: o.accept || 'text/html,application/xhtml+xml', 'accept-encoding': 'gzip, deflate, br', 'accept-language': 'en' },
    }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400) { res.resume(); return resolve({ status, location: String(res.headers.location || ''), type: '', body: Buffer.alloc(0) }); }
      /** @type {Buffer[]} */ const chunks = []; let n = 0;
      const head = () => ({ type: String(res.headers['content-type'] || '').toLowerCase(), robots: String(res.headers['x-robots-tag'] || ''), lastModified: String(res.headers['last-modified'] || '') });
      res.on('data', (c) => { n += c.length; if (n > max) { req.destroy(); return; } chunks.push(c); });
      res.on('end', () => {
        let body = Buffer.concat(chunks);
        const enc = String(res.headers['content-encoding'] || '').toLowerCase();
        try {
          if (enc === 'gzip') body = gunzipSync(body, { maxOutputLength: max * 4 });
          else if (enc === 'br') body = brotliDecompressSync(body, { maxOutputLength: max * 4 });
          else if (enc === 'deflate') body = inflateSync(body, { maxOutputLength: max * 4 });
        } catch { return reject(new SiteError(url, 'its response was garbled')); }
        resolve({ status, location: '', body, cut: n > max, ...head() });
      });
      res.on('error', () => reject(new SiteError(url, 'the connection dropped')));
      res.on('close', () => { if (n > max) resolve({ status, location: '', body: Buffer.concat(chunks), cut: true, ...head() }); });
    });
    req.on('timeout', () => { req.destroy(); reject(new SiteError(url, 'it took too long')); });
    req.on('error', (/** @type {any} */ e) => reject(new SiteError(url, e.code === 'PRIVATE_ADDRESS' ? 'it points inside a private network'
      : e.code === 'ENOTFOUND' ? 'that name has no DNS records' : e.code === 'ECONNREFUSED' ? 'it refused the connection'
        : /CERT|SSL|TLS/i.test(String(e.code || e.message)) ? 'its HTTPS certificate isn\'t valid' : 'the connection failed')));
    req.end();
  });
}

/**
 * A home page as served. A site that can't be read is a SiteError; a typed address that isn't one is a 400.
 * @param {unknown} raw @param {{ allowPrivate?: boolean, resolve?: typeof dnsLookup, ports?: boolean }} [o] tests only
 * @returns {Promise<{ url: string, html: string, robots: string, lastModified: string }>}
 */
export async function fetchPage(raw, o = {}) {
  const start = siteUrl(raw);
  const page = await get(start, { ...o, deadline: Date.now() + LIMITS.timeoutMs * 2 });
  if (page.type && !/html|xml/.test(page.type)) throw new SiteError(page.url, `it isn't a web page (${page.type.split(';')[0]})`);
  return { url: String(page.url), html: page.body.toString('utf8'), robots: page.robots, lastModified: page.lastModified };
}

/**
 * A picture a page names, through the same guards (D42). Platforms accept logos of up to 5 MB, so its limit is above a page's (D51). The bytes are not trusted to be a picture: the caller decodes them.
 * @param {string} address @param {{ allowPrivate?: boolean, resolve?: typeof dnsLookup, ports?: boolean }} [o] tests only
 * @returns {Promise<Buffer>}
 */
export async function fetchPicture(address, o = {}) {
  const res = await get(siteUrl(address), { ...o, accept: 'image/png,image/svg+xml,image/webp,image/*;q=0.8', maxBytes: LIMITS.pictureBytes, deadline: Date.now() + LIMITS.timeoutMs });
  if (/html|json|javascript/.test(res.type)) throw new SiteError(res.url, `it isn't a picture (${res.type.split(';')[0]})`);
  if (res.cut) throw new SiteError(res.url, 'the picture is too large');
  return res.body;
}
