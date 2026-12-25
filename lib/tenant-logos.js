// @ts-check
// Tenants' logos for the console (D42). Once a day SimplexCore opens the home page of each tenant's own website, as any
// visitor would, takes the logo it names (lib/logic/logo.js) and keeps it as one small square PNG. The browser only ever
// loads the kept copy, from SimplexCore. A platform is never asked for anything and nothing else from the page is kept.
// OwnHealth has no tenants here (counts only), so it is never visited.
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { corePool } from './db.js';
import { fetchPage, fetchPicture, SiteError } from './site-fetch.js';
import { isOwnSite, logoCandidates } from './logic/logo.js';

export const LOGO_SIZE = 192;
export const PER_TICK = 20;
const q = (/** @type {string} */ sql, /** @type {any[]} */ params = []) => corePool().query(sql, params).then((r) => r.rows);

/**
 * Any picture as a square PNG tile. A square, solid icon fills it; anything else sits inside with a margin, on white, or
 * on a dark tile when the logo itself is light (a white logo made for a dark header would vanish on white).
 * Throws when it isn't a picture or shows nothing. @param {Buffer} input @returns {Promise<Buffer>}
 */
export async function logoTile(input) {
  const opts = /** @type {const} */ ({ limitInputPixels: 40_000_000, failOn: 'error', density: 200 });
  const meta = await sharp(input, opts).metadata();
  let art = await sharp(input, opts).rotate().ensureAlpha().resize(LOGO_SIZE * 2, LOGO_SIZE * 2, { fit: 'inside' }).png().toBuffer();
  if (meta.hasAlpha !== false) {
    const { data } = await sharp(art).raw().toBuffer({ resolveWithObject: true });
    if (!data.some((v, i) => i % 4 === 3 && v > 16)) throw new Error('the picture is empty');
    // Its transparent margins go, so a small mark in a big canvas isn't a dot.
    art = await sharp(art).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 8 }).png().toBuffer().catch(() => art);
  }
  const { data, info } = await sharp(art).raw().toBuffer({ resolveWithObject: true });
  let light = 0; let seen = 0;
  for (let i = 0; i < data.length; i += 4) { const a = data[i + 3] / 255; seen += a; light += a * (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]); }
  const solid = seen / (data.length / 4) > 0.995;
  const ratio = info.width / info.height;
  const corner = `rgb(${data[0]}, ${data[1]}, ${data[2]})`;
  const background = solid ? corner : light / seen > 200 ? '#17212b' : '#ffffff';
  const inner = solid && ratio > 0.8 && ratio < 1.25 ? LOGO_SIZE : Math.round(LOGO_SIZE * 0.84);
  const fitted = await sharp(art).resize(inner, inner, { fit: inner === LOGO_SIZE ? 'cover' : 'inside' }).png().toBuffer();
  return sharp({ create: { width: LOGO_SIZE, height: LOGO_SIZE, channels: 3, background } })
    .composite([{ input: fitted, gravity: 'centre' }]).removeAlpha().png({ compressionLevel: 9 }).toBuffer();
}

/**
 * One tenant's logo from its website. Never throws: a site that can't be read is `failed`, one without a logo is `none`.
 * @param {{ host: string, hosts: string[], platform: string[] }} t
 * @param {{ page?: typeof fetchPage, picture?: typeof fetchPicture }} [deps] tests only
 * @returns {Promise<{ state: 'ok' | 'none' | 'failed', png: Buffer | null, why: string | null }>}
 */
export async function findLogo(t, { page = fetchPage, picture = fetchPicture } = {}) {
  let home;
  try { home = await page(`https://${t.host}`); }
  catch (e) { return { state: 'failed', png: null, why: e instanceof SiteError ? e.why : 'the website couldn\'t be read' }; }
  if (!isOwnSite(home.url, t.hosts)) return { state: 'none', png: null, why: `the address leads to another website (${new URL(home.url).hostname})` };
  const urls = logoCandidates(home.html, home.url, t.platform);
  if (!urls.length) return { state: 'none', png: null, why: 'the home page names no logo or icon' };
  let why = '';
  for (const u of urls) {
    try { return { state: 'ok', png: await logoTile(await picture(u)), why: null }; }
    catch (e) { why = why || (e instanceof SiteError ? e.why : 'it isn\'t a picture we can read'); }
  }
  return { state: 'failed', png: null, why: `the logo couldn't be read: ${why}` };
}

/**
 * Look again at the logos that are due: never looked, a day old, or the tenant's address changed. A few at a time.
 * @param {{ now?: Date, find?: (t: { host: string, hosts: string[], platform: string[] }) => ReturnType<typeof findLogo>, limit?: number }} [o]
 */
export async function refreshLogos({ now = new Date(), find = findLogo, limit = PER_TICK } = {}) {
  const due = await q(
    `select t.product_key, t.tenant_id, p.name as product_name, d.host,
            (select array_agg(h.host) from core.domains h where h.product_key = t.product_key and h.tenant_id = t.tenant_id and h.gone_at is null) as hosts
       from core.tenants t join core.products p on p.key = t.product_key and p.enabled and p.data_scope = 'directory'
       join lateral (select host from core.domains d where d.product_key = t.product_key and d.tenant_id = t.tenant_id and d.gone_at is null and d.state = 'active'
                      order by d.is_primary desc, d.host limit 1) d on true
       left join core.tenant_logos l on l.product_key = t.product_key and l.tenant_id = t.tenant_id
      where t.gone_at is null and (l.checked_at is null or l.host <> d.host or l.checked_at < $1::timestamptz - interval '1 day')
      order by l.checked_at nulls first, t.product_key, t.tenant_id limit $2`, [now, limit]);
  for (const t of due) {
    const r = await find({ host: t.host, hosts: t.hosts, platform: [t.product_key, t.product_name] });
    const sha = r.png ? createHash('sha256').update(r.png).digest('hex').slice(0, 16) : null;
    // A failed look keeps the last good picture; a site that no longer names one clears it.
    await q(`insert into core.tenant_logos as l (product_key, tenant_id, state, host, png, sha, why, checked_at, changed_at) values ($1,$2,$3,$4,$5,$6,$7,$8, case when $6::text is not null then $8::timestamptz end)
      on conflict (product_key, tenant_id) do update set state = excluded.state, host = excluded.host, why = excluded.why, checked_at = excluded.checked_at,
        png = case when excluded.state = 'failed' then l.png else excluded.png end, sha = case when excluded.state = 'failed' then l.sha else excluded.sha end,
        changed_at = case when excluded.state <> 'failed' and excluded.sha is distinct from l.sha then excluded.checked_at else l.changed_at end`,
    [t.product_key, t.tenant_id, r.state, t.host, r.png, sha, r.why, now]);
  }
  return due.length;
}

/** Every kept logo's version, by platform and tenant: { restful: { '<tenant id>': '<sha>' } }. */
export async function logoIndex() {
  /** @type {Record<string, Record<string, string>>} */ const out = {};
  for (const r of await q('select product_key, tenant_id, sha from core.tenant_logos where sha is not null')) (out[r.product_key] ||= {})[r.tenant_id] = r.sha;
  return out;
}

/** @param {string} product @param {string} tenant @returns {Promise<{ png: Buffer, sha: string } | null>} */
export async function logoOf(product, tenant) {
  return (await q('select png, sha from core.tenant_logos where product_key = $1 and tenant_id = $2 and png is not null', [product, tenant]))[0] || null;
}
