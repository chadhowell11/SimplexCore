// @ts-check
// Visit and admin-use counts, sent to SimplexCore (@simplexit/telemetry; docs/standards/TELEMETRY-DESIGN.md). Off until
// EXC_CORE_URL and EXC_CORE_TRAFFIC_KEY are set. Counts only: never a visitor, an address or a staff member. The names here
// must also be in SimplexCore's own list (docs/SIMPLEXCORE.md).
import { createTelemetry, localDay } from '@simplexit/telemetry';
import { env } from './env.js';
import { PLATFORM, ROLES } from './platform.js';
import { platformQuery } from './db.js';
import { tenants } from './registry.js';
import { NAV } from '../web/assets/js/nav.js';

export const NAMES = Object.freeze({ pages: ['home'], taps: [], outcomes: [], adminPages: NAV.map((n) => n.key), adminActions: ['update_saved', 'person_added'], roles: [...ROLES] });
/** @type {ReturnType<typeof createTelemetry> | null} */ let telemetry = null;
export const counts = () => (telemetry ||= createTelemetry({ url: env('coreUrl'), key: env('trafficKey'), product: PLATFORM.key, names: NAMES }));
/** @param {any} t */
export const asCounted = (t) => ({ id: t.id, timeZone: t.timezone, hosts: [...t.hosts, t.instantHost].filter(Boolean) });

/** The newest day that is over for every tenant, wherever it is. Pure. @param {string[]} timeZones @param {Date} now */
export function lastClosedDay(timeZones, now) {
  const today = (timeZones.length ? timeZones : ['UTC']).map((z) => localDay(now, z)).sort()[0];
  return new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}
/** Close the last finished day once: every live tenant is named, quiet ones too. @param {Date} [now] */
export async function closeFinishedDay(now = new Date()) {
  if (!counts().on) return null;
  const live = tenants().tenants().filter((t) => t.status === 'live');
  const day = lastClosedDay(live.map((t) => String(t.timezone)), now);
  if ((await platformQuery('select 1 from platform.telemetry_days where day = $1', [day])).rows[0]) return null;
  await counts().closeDay(day, live.map((t) => ({ tenant: t.id, totals: {} })));
  await platformQuery('insert into platform.telemetry_days (day) values ($1) on conflict do nothing', [day]);
  return day;
}
