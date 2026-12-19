// @ts-check
// The shape SimplexCore accepts from a platform's simplexcore.* views (setup/<key>.sql), checked row by row.
// A row that doesn't fit is dropped rather than stored half-understood; the views are ours, so that should not happen.

export const DOMAIN_STATES = /** @type {const} */ (['pending_dns', 'pending_tls', 'active', 'degraded', 'failed']);

/** @param {unknown} v @param {number} max */
const str = (v, max = 200) => (v == null ? null : String(v).slice(0, max));
/** @param {unknown} v */
const iso = (v) => {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
/** @param {unknown} v */
const count = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
};

/** @param {any} r */
export function normalizeTenant(r) {
  if (!r || r.tenant_id == null || !r.name) return null;
  return {
    tenant_id: str(r.tenant_id, 100),
    slug: str(r.slug, 100),
    name: str(r.name, 200),
    status: str(r.status, 40),
    plan: str(r.plan, 40),
    created_at: iso(r.created_at),
  };
}

/** @param {any} r */
export function normalizeDomain(r) {
  if (!r || !r.host) return null;
  const state = String(r.state || '');
  return {
    host: String(r.host).toLowerCase().slice(0, 253),
    tenant_id: str(r.tenant_id, 100),
    is_primary: r.is_primary === true,
    state: DOMAIN_STATES.includes(/** @type {any} */ (state)) ? state : 'pending_dns',
    verified_at: iso(r.verified_at),
    last_check_at: iso(r.last_check_at),
    last_check_error: str(r.last_check_error, 300),
  };
}

/** @param {any} r */
export function normalizeActivity(r) {
  if (!r) return null;
  const a = {
    users_total: count(r.users_total),
    active_1d: count(r.active_1d),
    active_7d: count(r.active_7d),
    active_30d: count(r.active_30d),
    new_30d: count(r.new_30d),
  };
  return Object.values(a).every((v) => v != null) ? /** @type {Record<keyof typeof a, number>} */ (a) : null;
}
