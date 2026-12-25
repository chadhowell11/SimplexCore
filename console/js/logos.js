// Every tenant and platform is shown with its logo (D42), from one place, so it looks the same on every page.
//   await loadLogos()                 once per page, before drawing: which tenants have a kept logo, and its version
//   tenantLogo({product_key, tenant_id, name}, 'lg')   the picture, or the name's initials on a tint when there is none
//   platformLogo('restful', 'Restful')                 the platform's own mark (console/brand/platforms/)
// A logo is decoration beside a name, so it is hidden from screen readers, and a list that can't be read never blocks a page.
import { h } from './dom.js';
import { apiFetch } from './api.js';
import { initials, tintOf } from './initials.js';

const PLATFORMS = ['restful', 'tatamiway', 'morphsight', 'ownhealth'];
const OWN_SITE = '_platform'; // lib/logic/telemetry/names.js PLATFORM_TENANT: the platform's own website
let known = {};

export async function loadLogos() {
  try { known = (await apiFetch('/api/logos')).logos || {}; } catch { known = {}; }
}

const letters = (name, size) => h('span', { class: `logo ${size} tint-${tintOf(name)}`, 'aria-hidden': 'true' }, initials(name));
function picture(src, name, size) {
  const img = h('img', { class: `logo ${size}`, src, alt: '', width: 40, height: 40, loading: 'lazy', decoding: 'async' });
  img.addEventListener('error', () => img.replaceWith(letters(name, size)), { once: true });
  return img;
}
/** @param {string} key @param {string} name @param {''|'sm'|'lg'} [size] */
export const platformLogo = (key, name, size = '') => (PLATFORMS.includes(key) ? picture(`/brand/platforms/${key}.png`, name, size) : letters(name || key, size));
/** @param {{ product_key: string, tenant_id: string|null, name: string|null }} t @param {''|'sm'|'lg'} [size] */
export function tenantLogo(t, size = '') {
  if (t.tenant_id === OWN_SITE) return platformLogo(t.product_key, t.name, size);
  const v = (known[t.product_key] || {})[t.tenant_id];
  const name = t.name || t.tenant_id || '';
  return v ? picture(`/api/logos/${encodeURIComponent(t.product_key)}/${encodeURIComponent(t.tenant_id)}?v=${v}`, name, size) : letters(name, size);
}
