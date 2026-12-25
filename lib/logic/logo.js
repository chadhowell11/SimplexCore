// @ts-check
// Which picture on a tenant's home page is its logo (D42). PURE: the HTML and its address are inputs; lib/tenant-logos.js
// fetches the page and the picture. Only pictures the page itself names are considered, never a guessed address such as
// /favicon.ico, because on a shared server a guessed address can answer with the platform's own icon.

/** @param {string} s */
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;|&apos;/gi, "'").replace(/&#x2f;/gi, '/').replace(/&amp;/g, '&');
/** @param {string} tag @param {string} name */
const attr = (tag, name) => { const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? decode(m[2] ?? m[3] ?? m[4] ?? '').trim() : ''; };
/** @param {string} h */
const bare = (h) => h.toLowerCase().replace(/^www\./, '');

/** Is this page still the tenant's own site? A parked or moved address can redirect to the platform's or a stranger's. @param {string} url @param {string[]} hosts */
export function isOwnSite(url, hosts) {
  let h; try { h = bare(new URL(url).hostname); } catch { return false; }
  return hosts.some((x) => bare(x) === h);
}

/**
 * The page's logo candidates, best first: its home-screen icon, a large icon, a logo picture in the header (named so, or
 * the picture inside the header's link home), a small icon.
 * @param {string} html @param {string} pageUrl
 * @param {string[]} [platform] the platform's own names; a picture filed under one of them is the platform's, not the tenant's
 * @returns {string[]} absolute http(s) addresses, at most five
 */
export function logoCandidates(html, pageUrl, platform = []) {
  const src = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, '');
  /** @type {{ url: string, rank: number }[]} */ const found = [];
  const mine = platform.map((p) => p.toLowerCase());
  const add = (/** @type {string} */ raw, /** @type {number} */ rank) => {
    let u; try { u = new URL(raw, pageUrl); } catch { return; }
    if (!raw || (u.protocol !== 'https:' && u.protocol !== 'http:')) return;
    const parts = u.pathname.toLowerCase().split('/').flatMap((p) => p.split(/[^a-z0-9]+/));
    if (parts.some((p) => mine.includes(p)) || /^\/sites\/(platform|starter)\//i.test(u.pathname)) return;
    if (!found.some((f) => f.url === u.href)) found.push({ url: u.href, rank });
  };
  for (const [tag] of src.matchAll(/<link\b[^>]*>/gi)) {
    const rels = attr(tag, 'rel').toLowerCase().split(/\s+/);
    const size = Math.max(0, ...attr(tag, 'sizes').split(/\s+/).map((s) => parseInt(s, 10) || 0));
    if (rels.some((r) => r.startsWith('apple-touch-icon'))) add(attr(tag, 'href'), 10_000 + (size || 180));
    else if (rels.includes('icon')) {
      const svg = /svg/i.test(attr(tag, 'type')) || /\.svg(\?|$)/i.test(attr(tag, 'href'));
      add(attr(tag, 'href'), svg ? 900 : size >= 96 ? 1000 + size : size || 32);
    }
  }
  const head = /<(header|nav)\b[\s\S]*?<\/\1\s*>/i.exec(src);
  for (const [tag] of (head ? head[0] : '').matchAll(/<img\b[^>]*>/gi)) {
    if (/logo|brand/i.test(`${attr(tag, 'class')} ${attr(tag, 'id')} ${attr(tag, 'alt')} ${attr(tag, 'src')}`)) add(attr(tag, 'src'), 500);
  }
  for (const [link] of (head ? head[0] : '').matchAll(/<a\b[^>]*>[\s\S]*?<\/a\s*>/gi)) {
    const href = attr(link.slice(0, link.indexOf('>') + 1), 'href');
    let to; try { to = new URL(href, pageUrl); } catch { continue; }
    if (!href || href.includes('#') || to.pathname !== '/' || !isOwnSite(to.href, [new URL(pageUrl).hostname])) continue;
    const img = /<img\b[^>]*>/i.exec(link);
    if (img) add(attr(img[0], 'src'), 400);
  }
  return found.sort((a, b) => b.rank - a.rank).slice(0, 5).map((f) => f.url);
}
