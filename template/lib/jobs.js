// @ts-check
// Work on a timer: the outbox (every 30 s), domain checks (every 5 min), closing a finished day's counts and clearing old
// outbox rows (hourly). EXC_JOBS=off stops all of it. A failure is reported and tried again next time.
import { outbox } from './email.js';
import { checkDomains } from './domains.js';
import { closeFinishedDay } from './telemetry.js';
import { report } from './observe.js';

/** @type {ReturnType<typeof setInterval>[]} */ let timers = [];
/** @param {string} name @param {number} ms @param {() => Promise<unknown>} fn */
function every(name, ms, fn) {
  let busy = false;
  const t = setInterval(async () => { if (busy) return; busy = true; try { await fn(); } catch (e) { report(e, { area: `job:${name}` }); } finally { busy = false; } }, ms);
  t.unref();
  timers.push(t);
}
export function startJobs() {
  outbox.start();
  every('domains', 5 * 60_000, () => checkDomains());
  every('close-day', 60 * 60_000, () => closeFinishedDay());
  every('outbox-purge', 60 * 60_000, () => outbox.purge(30));
}
export function stopJobs() { outbox.stop(); timers.forEach(clearInterval); timers = []; }
